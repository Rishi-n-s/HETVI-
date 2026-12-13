/* museum-multiplayer.js — Reliable Real-Time 2-Car Multiplayer Sync
   Transports:
   1) Instant local multi-tab: BroadcastChannel + localStorage storage events (no login needed)
   2) Cross-device cloud: Firebase Cloud Firestore (live when authenticated via lock.html) */
import { auth, db, doc, setDoc, deleteDoc, onAuthStateChanged } from './firebase.js';
import {
  collection,
  onSnapshot
} from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js';

const LOCAL_STORAGE_KEY = 'bakudi_museum_peers_v2';
const BC_CHANNEL_NAME = 'bakudi-museum-drive-v2';
const FIRESTORE_COLLECTION = 'typing_status';
const CLOUD_DOC_PREFIX = 'museum_car_';
const STALE_TIMEOUT_MS = 7500;
const INITIAL_CLOUD_WINDOW_MS = 180000;

export class MuseumMultiplayer {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.clientId = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `drv-${Math.random().toString(36).slice(2, 10)}-${Date.now()}`;
    this.joinedAt = Date.now();
    this.seq = 0;

    this.bc = null;
    this.peers = new Map();
    this.activePeerId = null;

    this.lastLocalSend = 0;
    this.lastCloudSend = 0;
    this.heartbeatTimer = null;
    this.pruneTimer = null;
    this.latestLocalState = null;
    this.lastHandledRaceId = null;

    this.cloudUser = null;
    this.unsubCloud = null;
    this.unsubAuth = null;
    this.cloudDisabled = false;
  }

  start(initialState) {
    this.latestLocalState = { ...initialState };

    // 1. Read any already-active local tabs from localStorage BEFORE first send
    this.readLocalStoragePeers();

    // 2. Same-origin BroadcastChannel + storage event listener
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(BC_CHANNEL_NAME);
        this.bc.onmessage = (ev) => {
          if (ev && ev.data) this.handleIncoming(ev.data, 'bc');
        };
      } catch (_) {}
    }

    this.onStorage = (ev) => {
      if (ev.key === LOCAL_STORAGE_KEY) {
        this.readLocalStoragePeers();
      }
    };
    window.addEventListener('storage', this.onStorage);

    // 3. Re-announce immediately when tab regains focus/visibility
    this.onWake = () => {
      this.readLocalStoragePeers();
      if (this.latestLocalState) {
        this.broadcastState(this.latestLocalState, true);
      }
    };
    window.addEventListener('focus', this.onWake);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.onWake();
    });

    // 4. Cross-device Cloud Firestore sync when Firebase user session is active
    try {
      this.unsubAuth = onAuthStateChanged(auth, (user) => {
        if (user && !this.cloudDisabled) {
          this.cloudUser = user;
          this.startCloudSync();
          if (this.callbacks.onCloudStatus) this.callbacks.onCloudStatus({ signedIn: true, email: user.email || '' });
        } else {
          this.cloudUser = null;
          this.stopCloudSync();
          if (this.callbacks.onCloudStatus) this.callbacks.onCloudStatus({ signedIn: false });
        }
      });
    } catch (_) {}

    // 5. Announce presence locally & start heartbeat + stale pruning
    this.broadcastState(this.latestLocalState, true);

    this.heartbeatTimer = setInterval(() => {
      if (this.latestLocalState) {
        this.broadcastState(this.latestLocalState, true);
      }
    }, 900);

    this.pruneTimer = setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      for (const [id, peer] of this.peers.entries()) {
        if (now - peer.lastSeen > STALE_TIMEOUT_MS) {
          this.removePeer(id);
        }
      }
    }, 4000);

    window.addEventListener('beforeunload', () => this.stop());
    window.addEventListener('pagehide', () => this.stop());
  }

  readLocalStoragePeers() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return;
      const map = JSON.parse(raw);
      const now = Date.now();
      for (const [id, entry] of Object.entries(map)) {
        if (!entry || id === this.clientId) continue;
        if (now - (entry.ts || 0) > STALE_TIMEOUT_MS) continue;
        this.handleIncoming({ type: 'car_state', ...entry }, 'ls');
      }
    } catch (_) {}
  }

  writeLocalStorageEntry(payload) {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      const map = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      for (const [id, entry] of Object.entries(map)) {
        if (!entry || now - (entry.ts || 0) > STALE_TIMEOUT_MS) {
          delete map[id];
        }
      }
      map[this.clientId] = { ...payload, ts: now };
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  removeLocalStorageEntry() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return;
      const map = JSON.parse(raw);
      delete map[this.clientId];
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  startCloudSync() {
    if (this.unsubCloud || !this.cloudUser || this.cloudDisabled) return;
    try {
      const colRef = collection(db, FIRESTORE_COLLECTION);
      this.unsubCloud = onSnapshot(
        colRef,
        (snap) => {
          const now = Date.now();
          snap.docChanges().forEach((chg) => {
            const docId = chg.doc.id;
            if (!docId.startsWith(CLOUD_DOC_PREFIX)) return;
            const id = docId.slice(CLOUD_DOC_PREFIX.length);
            if (id === this.clientId) return;
            if (chg.type === 'removed') {
              this.removePeer(id);
              return;
            }
            const data = chg.doc.data();
            if (!data) return;
            // Ignore only very old abandoned docs on initial snapshot; always accept live 'modified' heartbeats regardless of clock skew
            if (chg.type === 'added' && (now - (data.ts || 0) > INITIAL_CLOUD_WINDOW_MS)) return;
            this.handleIncoming({ type: 'car_state', id, liveWrite: chg.type === 'modified', ...data }, 'cloud');
          });
        },
        (err) => {
          console.warn('[Multiplayer] Firestore sync unavailable (using local multi-tab):', err?.code || err);
          this.cloudDisabled = true;
          this.stopCloudSync();
        }
      );

      if (this.latestLocalState) {
        this.pushCloudState(this.buildPayload(this.latestLocalState), true);
      }
    } catch (err) {
      this.cloudDisabled = true;
    }
  }

  stopCloudSync() {
    if (this.unsubCloud) {
      try { this.unsubCloud(); } catch (_) {}
      this.unsubCloud = null;
    }
  }

  pushCloudState(payload, force = false) {
    if (!this.cloudUser || this.cloudDisabled) return;
    const now = performance.now();
    if (!force && now - this.lastCloudSend < 140) return;
    this.lastCloudSend = now;

    setDoc(doc(db, FIRESTORE_COLLECTION, `${CLOUD_DOC_PREFIX}${this.clientId}`), {
      ...payload,
      ts: Date.now()
    }).catch((err) => {
      if (err?.code === 'permission-denied') {
        this.cloudDisabled = true;
        this.stopCloudSync();
      }
    });
  }

  buildPayload(state) {
    this.seq += 1;
    return {
      id: this.clientId,
      joinedAt: this.joinedAt,
      seq: this.seq,
      x: +state.x.toFixed(3),
      y: +state.y.toFixed(3),
      z: +state.z.toFixed(3),
      heading: +state.heading.toFixed(4),
      speed: +state.speed.toFixed(2),
      steerAngle: +state.steerAngle.toFixed(3),
      paint: state.paint || 'orange',
      boosting: !!state.boosting,
      braking: !!state.braking,
      raceMode: state.raceMode || 'museum',
      raceId: state.raceId || null,
      raceStartAt: state.raceStartAt || 0,
      raceLap: state.raceLap || 1,
      raceProg: +(state.raceProg || 0).toFixed(4),
      raceFinishedAt: state.raceFinishedAt || 0,
      bumperScore: state.bumperScore || 0,
      bumperHits: state.bumperHits || 0
    };
  }

  broadcastState(state, force = false) {
    if (!state) return;
    this.latestLocalState = { ...state };
    const now = performance.now();
    if (!force && now - this.lastLocalSend < 45) return;
    this.lastLocalSend = now;

    const payload = this.buildPayload(state);

    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'car_state', ...payload });
      } catch (_) {}
    }

    this.writeLocalStorageEntry(payload);
    this.pushCloudState(payload, force);
  }

  sendHorn() {
    const payload = { id: this.clientId, t: Date.now() };
    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'car_horn', ...payload });
      } catch (_) {}
    }
    if (this.cloudUser && !this.cloudDisabled && this.latestLocalState) {
      setDoc(doc(db, FIRESTORE_COLLECTION, `${CLOUD_DOC_PREFIX}${this.clientId}`), {
        ...this.buildPayload(this.latestLocalState),
        hornAt: payload.t,
        ts: Date.now()
      }).catch(() => {});
    }
  }

  sendBump({ dx = 0, dz = 0, power = 14 } = {}) {
    const payload = { id: this.clientId, t: Date.now(), dx: +dx.toFixed(3), dz: +dz.toFixed(3), power: +power.toFixed(2) };
    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'car_bump', ...payload });
      } catch (_) {}
    }
    if (this.cloudUser && !this.cloudDisabled && this.latestLocalState) {
      setDoc(doc(db, FIRESTORE_COLLECTION, `${CLOUD_DOC_PREFIX}${this.clientId}`), {
        ...this.buildPayload(this.latestLocalState),
        bumpAt: payload.t,
        bumpDx: payload.dx,
        bumpDz: payload.dz,
        bumpPower: payload.power,
        ts: Date.now()
      }).catch(() => {});
    }
  }

  sendRaceSync({ raceId, mode, startAt }) {
    this.lastHandledRaceId = raceId;
    const payload = { id: this.clientId, raceId, mode, startAt, t: Date.now() };
    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'race_sync', ...payload });
      } catch (_) {}
    }
    if (this.latestLocalState) {
      this.latestLocalState.raceId = raceId;
      this.latestLocalState.raceMode = mode;
      this.latestLocalState.raceStartAt = startAt;
      this.broadcastState(this.latestLocalState, true);
    }
  }

  handleIncoming(msg, source = 'bc') {
    if (!msg || !msg.id || msg.id === this.clientId) return;

    if (msg.type === 'car_horn') {
      if (this.callbacks.onPeerHorn) this.callbacks.onPeerHorn(msg);
      return;
    }
    if (msg.type === 'car_bump') {
      if (this.callbacks.onPeerBump) this.callbacks.onPeerBump(msg);
      return;
    }
    if (msg.type === 'race_sync') {
      if (msg.raceId && msg.raceId !== this.lastHandledRaceId) {
        this.lastHandledRaceId = msg.raceId;
        if (this.callbacks.onPeerRaceSync) this.callbacks.onPeerRaceSync(msg);
      }
      return;
    }
    if (msg.type === 'car_leave') {
      this.removePeer(msg.id);
      return;
    }
    if (msg.type !== 'car_state') return;

    const existing = this.peers.get(msg.id);
    if (existing && msg.seq <= existing.lastSeq && existing.lastSource === source && (Date.now() - existing.lastSeen) < 2200) {
      return;
    }

    if (existing && msg.hornAt && msg.hornAt !== existing.hornAt && this.callbacks.onPeerHorn) {
      this.callbacks.onPeerHorn(msg);
    }
    if (existing && msg.bumpAt && msg.bumpAt !== existing.bumpAt && this.callbacks.onPeerBump) {
      this.callbacks.onPeerBump({ id: msg.id, dx: msg.bumpDx || 0, dz: msg.bumpDz || 0, power: msg.bumpPower || 12 });
    }

    const isNewPeer = !existing;
    const nowMs = Date.now();
    const peerData = {
      id: msg.id,
      joinedAt: msg.joinedAt || nowMs,
      x: msg.x ?? 0,
      y: msg.y ?? 0,
      z: msg.z ?? 0,
      heading: msg.heading ?? 0,
      speed: msg.speed ?? 0,
      steerAngle: msg.steerAngle ?? 0,
      paint: msg.paint || 'rose',
      boosting: !!msg.boosting,
      braking: !!msg.braking,
      hornAt: msg.hornAt || (existing?.hornAt || 0),
      bumpAt: msg.bumpAt || (existing?.bumpAt || 0),
      raceMode: msg.raceMode || 'museum',
      raceId: msg.raceId || null,
      raceStartAt: msg.raceStartAt || 0,
      raceLap: msg.raceLap || 1,
      raceProg: msg.raceProg || 0,
      raceFinishedAt: msg.raceFinishedAt || 0,
      bumperScore: msg.bumperScore || 0,
      bumperHits: msg.bumperHits || 0,
      lastSeen: nowMs,
      lastSeq: msg.seq || 0,
      lastSource: source
    };
    this.peers.set(msg.id, peerData);

    // Switch immediately off any silent/ghost peer when a fresher live peer sends heartbeats
    if (this.activePeerId && this.activePeerId !== msg.id) {
      const currentActive = this.peers.get(this.activePeerId);
      const activeSilent = !currentActive || (nowMs - currentActive.lastSeen) > 2800;
      const newerLive = (msg.liveWrite || source === 'bc') && currentActive && peerData.joinedAt > currentActive.joinedAt;
      if (activeSilent || newerLive) {
        this.peers.delete(this.activePeerId);
        this.activePeerId = msg.id;
      }
    }

    const becameActive = !this.activePeerId || !this.peers.has(this.activePeerId);
    if (becameActive) {
      this.activePeerId = msg.id;
    }

    if ((isNewPeer || becameActive) && msg.id === this.activePeerId) {
      const iAmSecondCar = this.joinedAt > peerData.joinedAt ||
        (this.joinedAt === peerData.joinedAt && this.clientId > peerData.id);
      if (this.callbacks.onPeerJoin) {
        this.callbacks.onPeerJoin(peerData, iAmSecondCar);
      }
      if (this.latestLocalState) {
        this.broadcastState(this.latestLocalState, true);
      }
    }

    if (peerData.raceId && peerData.raceId !== this.lastHandledRaceId && peerData.raceMode && peerData.raceMode !== 'museum') {
      const age = Date.now() - (peerData.raceStartAt || 0);
      if (age < 15000 && this.callbacks.onPeerRaceSync) {
        this.lastHandledRaceId = peerData.raceId;
        this.callbacks.onPeerRaceSync({
          id: peerData.id,
          raceId: peerData.raceId,
          mode: peerData.raceMode,
          startAt: peerData.raceStartAt
        });
      }
    }

    if (msg.id === this.activePeerId && this.callbacks.onPeerState) {
      this.callbacks.onPeerState(peerData);
    }
  }

  removePeer(id) {
    if (!this.peers.has(id)) return;
    this.peers.delete(id);
    if (this.activePeerId === id) {
      this.activePeerId = this.peers.size > 0 ? this.peers.keys().next().value : null;
      if (!this.activePeerId && this.callbacks.onPeerLeave) {
        this.callbacks.onPeerLeave();
      }
    }
  }

  stop() {
    clearInterval(this.heartbeatTimer);
    clearInterval(this.pruneTimer);
    window.removeEventListener('storage', this.onStorage);
    window.removeEventListener('focus', this.onWake);
    if (this.unsubAuth) {
      try { this.unsubAuth(); } catch (_) {}
    }
    this.stopCloudSync();
    this.removeLocalStorageEntry();

    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'car_leave', id: this.clientId });
        this.bc.close();
      } catch (_) {}
    }
    if (this.cloudUser && !this.cloudDisabled) {
      deleteDoc(doc(db, FIRESTORE_COLLECTION, `${CLOUD_DOC_PREFIX}${this.clientId}`)).catch(() => {});
    }
  }
}
