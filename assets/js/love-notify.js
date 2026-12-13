/* love-notify.js — 100% Free Native Browser Web Push + Live Firestore Alerts
   No 3rd-party app required · Zero billing card needed */
import { auth, db, doc, setDoc, getDoc, onAuthStateChanged } from './firebase.js';
import { onSnapshot } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js';

const VAPID_PUBLIC_KEY = 'BCSF4By3TE9VpuX2xqDIj-_b-hIMsghGZ_Cb8W-dC-JPcnvOE5HFucK-xGe78v9gRDBZepOxaDt0yw77jJiok2o';
const SEEN_ID_STORAGE_KEY = 'bakudi_last_seen_ping_id';
const BC_NOTIFY_CHANNEL = 'bakudi-love-notify';

const TAB_ID = `tab-${Math.random().toString(36).slice(2, 9)}`;
const PAGE_BOOT_TS = Date.now();

function getPushRelayEndpoint() {
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return 'https://mari-bakudi.vercel.app/api/send-push';
  }
  return '/api/send-push';
}

let currentUser = null;
let unsubNotif = null;
let unsubPartnerSub = null;
let partnerPushSub = null;
let bc = null;

function isHetviUser(user) {
  return ((user?.email || '').toLowerCase().includes('hetvi'));
}

function getMySubDocId(user) {
  return isHetviUser(user) ? 'love_push_sub_bakudi' : 'love_push_sub_rishi';
}

function getPartnerSubDocId(user) {
  return isHetviUser(user) ? 'love_push_sub_rishi' : 'love_push_sub_bakudi';
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function playLoveChime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      g.gain.setValueAtTime(0.001, now + idx * 0.08);
      g.gain.linearRampToValueAtTime(0.08, now + idx * 0.08 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.45);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.5);
    });
  } catch (_) {}
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function triggerLocalDeviceNotification({ title, body, url = 'index.html', tag = 'bakudi-love-alert' }) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const opts = {
      body,
      icon: 'assets/images/icon-192.png',
      badge: 'assets/images/icon-192.png',
      vibrate: [200, 100, 200],
      tag,
      renotify: true,
      data: { url }
    };
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) {
        await reg.showNotification(title, opts);
        return true;
      }
    }
    new Notification(title, opts);
    return true;
  } catch (_) {
    return false;
  }
}

export async function subscribeThisDeviceToPush(askPermission = false) {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return { supported: false, reason: 'Push not supported on this browser.' };
  }

  let perm = Notification.permission;
  if (perm !== 'granted') {
    if (!askPermission) return { supported: true, granted: false };
    perm = await Notification.requestPermission();
  }
  if (perm !== 'granted') {
    return { supported: true, granted: false, reason: 'Notification permission denied.' };
  }

  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) {
    reg = await navigator.serviceWorker.register('sw.js');
  }
  await navigator.serviceWorker.ready;

  if (!('pushManager' in reg)) {
    return { supported: false, granted: true, reason: 'Browser alerts allowed, but PushManager unavailable (use HTTPS / Home Screen PWA on iOS).' };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
  }

  const subJson = sub.toJSON();
  const activeUser = currentUser || auth.currentUser;
  if (activeUser && subJson?.endpoint) {
    const subDocId = getMySubDocId(activeUser);
    await setDoc(doc(db, 'typing_status', subDocId), {
      subscription: subJson,
      email: activeUser.email || '',
      updatedAt: Date.now()
    });
  }

  return { supported: true, granted: true, subscription: subJson };
}

function ensureNotifyStyles() {
  if (document.getElementById('bakudi-love-notify-styles')) return;
  const style = document.createElement('style');
  style.id = 'bakudi-love-notify-styles';
  style.textContent = `
    #bakudi-send-alert-modal {
      position: fixed;
      inset: 0;
      z-index: 10040;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: radial-gradient(circle at 50% 25%, rgba(209, 36, 80, 0.16), rgba(10, 5, 10, 0.82) 70%);
      backdrop-filter: blur(22px) saturate(140%);
      -webkit-backdrop-filter: blur(22px) saturate(140%);
      font-family: 'Quicksand', 'Inter', sans-serif;
      opacity: 0;
      transition: opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #bakudi-send-alert-modal.is-open {
      opacity: 1;
    }
    .ln-card {
      position: relative;
      width: 100%;
      max-width: 450px;
      max-height: 92vh;
      overflow-y: auto;
      border-radius: 28px;
      padding: 24px 22px 20px;
      color: #fdf6f8;
      background: linear-gradient(165deg, rgba(34, 18, 28, 0.94) 0%, rgba(19, 10, 17, 0.96) 100%);
      border: 1px solid rgba(255, 183, 197, 0.22);
      box-shadow:
        0 32px 72px rgba(0, 0, 0, 0.65),
        0 0 60px rgba(209, 36, 80, 0.14),
        inset 0 1px 0 rgba(255, 255, 255, 0.18);
      transform: translateY(16px) scale(0.97);
      transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #bakudi-send-alert-modal.is-open .ln-card {
      transform: translateY(0) scale(1);
    }
    .ln-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
    }
    .ln-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .ln-icon-badge {
      width: 44px;
      height: 44px;
      border-radius: 15px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #d12450 0%, #ff758c 100%);
      color: #fff;
      box-shadow: 0 10px 24px rgba(209, 36, 80, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.4);
    }
    .ln-title {
      margin: 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.01em;
      color: #fff;
      line-height: 1.2;
    }
    .ln-subtitle {
      margin: 2px 0 0;
      font-size: 11.5px;
      font-weight: 500;
      color: rgba(255, 198, 211, 0.78);
    }
    #ln-close-btn {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: rgba(255, 255, 255, 0.8);
      cursor: pointer;
      transition: background 0.2s ease, transform 0.2s ease, color 0.2s ease;
    }
    #ln-close-btn:hover {
      background: rgba(255, 117, 140, 0.2);
      color: #fff;
      transform: scale(1.06);
    }
    #ln-partner-ready {
      display: flex;
      align-items: center;
      gap: 9px;
      margin: 0 0 16px;
      padding: 9px 13px;
      border-radius: 14px;
      font-size: 12px;
      font-weight: 600;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #ffd9a0;
      transition: background 0.25s ease, border-color 0.25s ease, color 0.25s ease;
    }
    #ln-partner-ready::before {
      content: '';
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex-shrink: 0;
      background: currentColor;
      box-shadow: 0 0 10px currentColor;
    }
    #ln-partner-ready.is-ready {
      background: rgba(52, 211, 153, 0.1);
      border-color: rgba(52, 211, 153, 0.28);
      color: #86efac;
    }
    .ln-field-label {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: rgba(255, 198, 211, 0.72);
      margin: 0 0 6px 2px;
    }
    .ln-input {
      width: 100%;
      box-sizing: border-box;
      padding: 11px 14px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.055);
      border: 1px solid rgba(255, 255, 255, 0.13);
      color: #fff;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 500;
      line-height: 1.45;
      margin-bottom: 12px;
      outline: none;
      transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease;
    }
    .ln-input:focus {
      background: rgba(255, 255, 255, 0.085);
      border-color: rgba(255, 117, 140, 0.65);
      box-shadow: 0 0 0 3px rgba(209, 36, 80, 0.18);
    }
    .ln-presets {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin: 2px 0 16px;
    }
    .ln-preset {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(255, 183, 197, 0.09);
      border: 1px solid rgba(255, 183, 197, 0.22);
      color: #ffdbe3;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ln-preset:hover {
      background: rgba(255, 117, 140, 0.2);
      border-color: rgba(255, 117, 140, 0.5);
      transform: translateY(-1px);
    }
    .ln-preset.is-active {
      background: linear-gradient(135deg, rgba(209, 36, 80, 0.85), rgba(255, 117, 140, 0.85));
      border-color: rgba(255, 255, 255, 0.38);
      color: #fff;
      box-shadow: 0 6px 16px rgba(209, 36, 80, 0.32);
    }
    #ln-send-btn {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 13px 18px;
      border-radius: 16px;
      background: linear-gradient(135deg, #d12450 0%, #ff6b8b 100%);
      border: 1px solid rgba(255, 255, 255, 0.28);
      color: #fff;
      font-family: inherit;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.01em;
      cursor: pointer;
      box-shadow: 0 12px 28px rgba(209, 36, 80, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.35);
      transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.22s ease, opacity 0.2s ease;
    }
    #ln-send-btn:hover:not(:disabled) {
      transform: translateY(-1.5px);
      box-shadow: 0 16px 34px rgba(209, 36, 80, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.45);
    }
    #ln-send-btn:active:not(:disabled) {
      transform: translateY(1px) scale(0.985);
    }
    #ln-status {
      margin: 10px 0 0;
      min-height: 18px;
      padding: 0 4px;
      font-size: 12px;
      font-weight: 600;
      color: #ffc2cf;
      text-align: center;
      line-height: 1.4;
    }
    .ln-tools {
      margin-top: 14px;
      padding-top: 14px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .ln-tool-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 8px 8px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.055);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: rgba(255, 232, 238, 0.9);
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.2s ease, border-color 0.2s ease, transform 0.18s ease;
    }
    .ln-tool-btn:hover {
      background: rgba(255, 255, 255, 0.11);
      border-color: rgba(255, 183, 197, 0.35);
      transform: translateY(-1px);
    }
    .ln-tool-btn.is-test {
      background: rgba(52, 211, 153, 0.11);
      border-color: rgba(52, 211, 153, 0.28);
      color: #a7f3d0;
    }
    .ln-tool-btn.is-test:hover {
      background: rgba(52, 211, 153, 0.2);
    }
    @media (max-width: 440px) {
      .ln-card { padding: 20px 16px 16px; border-radius: 24px; }
      .ln-tools { grid-template-columns: 1fr 1fr; }
      #ln-copy-sub-btn { grid-column: span 2; }
    }
    #bakudi-live-notify-toast {
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translate(-50%, -140%);
      z-index: 10050;
      width: min(92vw, 410px);
      background: linear-gradient(155deg, rgba(34, 17, 28, 0.94), rgba(18, 9, 16, 0.96));
      backdrop-filter: blur(22px) saturate(140%);
      -webkit-backdrop-filter: blur(22px) saturate(140%);
      border: 1px solid rgba(255, 183, 197, 0.32);
      border-radius: 22px;
      padding: 13px 14px;
      color: #fdf6f8;
      box-shadow: 0 22px 48px rgba(0, 0, 0, 0.5), 0 0 36px rgba(209, 36, 80, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.18);
      font-family: 'Quicksand', 'Inter', sans-serif;
      display: flex;
      align-items: center;
      gap: 12px;
      transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease;
      opacity: 0;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

function showFloatingLoveBanner({ title, body, url = 'index.html', senderName = 'Rishi' }) {
  ensureNotifyStyles();
  let banner = document.getElementById('bakudi-live-notify-toast');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'bakudi-live-notify-toast';
    document.body.appendChild(banner);
  }

  banner.innerHTML = `
    <div style="width:42px;height:42px;border-radius:14px;background:linear-gradient(135deg,#d12450,#ff758c);display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 8px 18px rgba(209,36,80,0.35);">
      <span class="material-symbols-outlined" style="font-size:20px;color:#fff;font-variation-settings:'FILL' 1;">favorite</span>
    </div>
    <div style="flex:1;min-width:0;">
      <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.09em;color:#ffb7c5;">${escapeHtml(senderName)} · Just now</div>
      <div style="font-family:'Playfair Display',Georgia,serif;font-size:15px;font-weight:700;color:#ffffff;margin-top:1px;line-height:1.25;">${escapeHtml(title)}</div>
      <div style="font-size:12.5px;color:rgba(255,255,255,0.82);margin-top:2px;line-height:1.35;">${escapeHtml(body)}</div>
    </div>
    <button type="button" id="bakudi-toast-close" aria-label="Close alert" style="width:28px;height:28px;border-radius:999px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.12);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
      <span class="material-symbols-outlined" style="font-size:16px;pointer-events:none;">close</span>
    </button>
  `;

  banner.onclick = (e) => {
    if (e.target && e.target.id === 'bakudi-toast-close') {
      banner.style.transform = 'translate(-50%, -140%)';
      banner.style.opacity = '0';
      return;
    }
    if (url && !window.location.pathname.endsWith(url)) {
      window.location.href = url;
    }
  };

  requestAnimationFrame(() => {
    banner.style.transform = 'translate(-50%, 0)';
    banner.style.opacity = '1';
  });

  clearTimeout(banner._hideTimer);
  banner._hideTimer = setTimeout(() => {
    banner.style.transform = 'translate(-50%, -140%)';
    banner.style.opacity = '0';
  }, 9000);
}

function handleIncomingPing(data) {
  if (!data || !data.pingId || !data.body) return;
  if (data.senderTab === TAB_ID) return;
  if ((data.sentAt || 0) < PAGE_BOOT_TS - 4000) return;

  const lastSeen = localStorage.getItem(SEEN_ID_STORAGE_KEY);
  if (lastSeen === data.pingId) return;
  localStorage.setItem(SEEN_ID_STORAGE_KEY, data.pingId);

  playLoveChime();
  showFloatingLoveBanner(data);
  triggerLocalDeviceNotification({
    title: data.title || 'From Rishi ❤️',
    body: data.body,
    url: data.url || 'index.html',
    tag: `love-${data.pingId}`
  });
}

function updatePartnerBadgeUI() {
  const el = document.getElementById('ln-partner-ready');
  if (!el) return;
  if (partnerPushSub) {
    el.textContent = 'Her phone is subscribed for lock-screen alerts';
    el.classList.add('is-ready');
  } else {
    el.textContent = 'Waiting for partner to tap Allow Alerts on her phone';
    el.classList.remove('is-ready');
  }
}

function setupReceivers() {
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(BC_NOTIFY_CHANNEL);
      bc.onmessage = (ev) => {
        if (ev?.data) handleIncomingPing(ev.data);
      };
    } catch (_) {}
  }

  try {
    onAuthStateChanged(auth, (user) => {
      currentUser = user || null;
      if (user) {
        if (!unsubNotif) {
          unsubNotif = onSnapshot(doc(db, 'typing_status', 'love_notification'), (snap) => {
            if (snap.exists()) handleIncomingPing(snap.data());
          }, () => {});
        }
        const partnerDocId = getPartnerSubDocId(user);
        if (!unsubPartnerSub) {
          unsubPartnerSub = onSnapshot(doc(db, 'typing_status', partnerDocId), (snap) => {
            partnerPushSub = snap.exists() ? (snap.data()?.subscription || null) : null;
            updatePartnerBadgeUI();
          }, () => {});
        }
        // Silently sync Web Push subscription if already granted on this device
        subscribeThisDeviceToPush(false).catch(() => {});
      } else {
        if (unsubNotif) { unsubNotif(); unsubNotif = null; }
        if (unsubPartnerSub) { unsubPartnerSub(); unsubPartnerSub = null; }
        partnerPushSub = null;
      }
    });
  } catch (_) {}
}

export async function sendLovePhoneNotification({
  title = 'From Rishi ❤️',
  body = 'Thinking of you right now, Bakudi! 💕',
  url = 'anniversary.html'
} = {}) {
  const cleanTitle = (title || 'From Rishi ❤️').trim();
  const cleanBody = (body || '').trim();
  if (!cleanBody) {
    throw new Error('Please enter a message first.');
  }

  const pingId = `p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const activeUser = currentUser || auth.currentUser;
  const senderName = isHetviUser(activeUser) ? 'Hetvi' : 'Rishi';
  const payload = {
    pingId,
    title: cleanTitle,
    body: cleanBody,
    url,
    senderName,
    senderTab: TAB_ID,
    sentAt: Date.now()
  };

  let firestoreOk = false;
  let webPushOk = false;
  let webPushDetail = '';

  if (activeUser) {
    try {
      await setDoc(doc(db, 'typing_status', 'love_notification'), payload);
      firestoreOk = true;
    } catch (_) {}

    // Fetch latest partner subscription if not yet cached
    if (!partnerPushSub) {
      try {
        const snap = await getDoc(doc(db, 'typing_status', getPartnerSubDocId(activeUser)));
        if (snap.exists()) partnerPushSub = snap.data()?.subscription || null;
      } catch (_) {}
    }

    if (partnerPushSub) {
      try {
        const res = await fetch(getPushRelayEndpoint(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: partnerPushSub,
            title: cleanTitle,
            body: cleanBody,
            url: url.startsWith('./') ? url : `./${url}`
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          webPushOk = true;
        } else {
          webPushDetail = data.error || `HTTP ${res.status}`;
        }
      } catch (err) {
        webPushDetail = 'Relay /api/send-push unavailable.';
      }
    }
  }

  if (bc) {
    try { bc.postMessage(payload); } catch (_) {}
  }

  return { firestoreOk, webPushOk, webPushDetail, hasPartnerSub: !!partnerPushSub, payload };
}

function ensureModalBuilt() {
  if (document.getElementById('bakudi-send-alert-modal')) return;
  ensureNotifyStyles();

  const modal = document.createElement('div');
  modal.id = 'bakudi-send-alert-modal';

  modal.innerHTML = `
    <div class="ln-card" role="dialog" aria-modal="true" aria-labelledby="ln-modal-title">
      <div class="ln-header">
        <div class="ln-header-left">
          <div class="ln-icon-badge">
            <span class="material-symbols-outlined" style="font-size:22px;font-variation-settings:'FILL' 1;">notifications_active</span>
          </div>
          <div>
            <h3 id="ln-modal-title" class="ln-title">Send a Love Alert</h3>
            <p class="ln-subtitle">Instant Web Push & live story ping</p>
          </div>
        </div>
        <button id="ln-close-btn" type="button" aria-label="Close">
          <span class="material-symbols-outlined" style="font-size:18px;">close</span>
        </button>
      </div>

      <p id="ln-partner-ready">Checking partner push status...</p>

      <label class="ln-field-label" for="ln-title-input">Notification Title</label>
      <input id="ln-title-input" class="ln-input" type="text" value="From Rishi ❤️" />

      <label class="ln-field-label" for="ln-body-input">Your Message</label>
      <textarea id="ln-body-input" class="ln-input" rows="3" placeholder="Write any message for her phone notification..." style="resize:vertical;">Thinking of you right now, Bakudi! ❤️ Open our story when you see this ✨</textarea>

      <div class="ln-presets">
        <button type="button" class="ln-preset" data-msg="Just wanted to remind you that I love you so much! ❤️" data-url="index.html">
          <span class="material-symbols-outlined" style="font-size:14px;font-variation-settings:'FILL' 1;">favorite</span>
          I Love You
        </button>
        <button type="button" class="ln-preset" data-msg="Come drive with me in our 3D Car Museum! 🚗💕" data-url="museum.html">
          <span class="material-symbols-outlined" style="font-size:14px;font-variation-settings:'FILL' 1;">directions_car</span>
          3D Museum
        </button>
        <button type="button" class="ln-preset" data-msg="Open our Anniversary surprises & love letter, my fiancé! 💍✨" data-url="anniversary.html">
          <span class="material-symbols-outlined" style="font-size:14px;font-variation-settings:'FILL' 1;">celebration</span>
          Surprise
        </button>
      </div>

      <button id="ln-send-btn" type="button">
        <span class="material-symbols-outlined" style="font-size:18px;font-variation-settings:'FILL' 1;">send</span>
        <span>Send Notification Now</span>
      </button>

      <p id="ln-status"></p>

      <div class="ln-tools">
        <button id="ln-enable-browser-btn" class="ln-tool-btn" type="button">
          <span class="material-symbols-outlined" style="font-size:15px;">notifications</span>
          <span>Allow Alerts</span>
        </button>
        <button id="ln-test-self-btn" class="ln-tool-btn is-test" type="button">
          <span class="material-symbols-outlined" style="font-size:15px;">smartphone</span>
          <span>Test My Phone</span>
        </button>
        <button id="ln-copy-sub-btn" class="ln-tool-btn" type="button">
          <span class="material-symbols-outlined" style="font-size:15px;">content_copy</span>
          <span>Copy Sub JSON</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  updatePartnerBadgeUI();

  let chosenUrl = 'index.html';
  const close = () => {
    modal.classList.remove('is-open');
    setTimeout(() => {
      if (!modal.classList.contains('is-open')) modal.style.display = 'none';
    }, 260);
  };
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.getElementById('ln-close-btn').addEventListener('click', close);

  const presets = modal.querySelectorAll('.ln-preset');
  presets.forEach((btn) => {
    btn.addEventListener('click', () => {
      presets.forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      document.getElementById('ln-body-input').value = btn.dataset.msg;
      chosenUrl = btn.dataset.url || 'index.html';
    });
  });

  document.getElementById('ln-enable-browser-btn').addEventListener('click', async () => {
    const status = document.getElementById('ln-status');
    status.textContent = 'Enabling native Web Push...';
    try {
      const res = await subscribeThisDeviceToPush(true);
      if (res.subscription) {
        status.textContent = 'This phone is now subscribed for lock-screen alerts! 🔔';
      } else {
        status.textContent = res.reason || 'Browser alerts allowed!';
      }
    } catch (err) {
      status.textContent = err?.message || 'Could not enable push on this browser.';
    }
  });

  document.getElementById('ln-test-self-btn').addEventListener('click', async () => {
    const status = document.getElementById('ln-status');
    const title = (document.getElementById('ln-title-input').value || 'From Rishi ❤️').trim();
    const body = (document.getElementById('ln-body-input').value || 'Test notification working! 🔔❤️').trim();
    status.textContent = 'Testing Web Push on this device...';
    try {
      const subRes = await subscribeThisDeviceToPush(true);
      if (!subRes.subscription) {
        await triggerLocalDeviceNotification({ title, body, url: chosenUrl, tag: `love-test-${Date.now()}` });
        status.textContent = subRes.reason || 'Triggered local browser alert (no PushManager on this browser).';
        return;
      }
      const res = await fetch(getPushRelayEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: subRes.subscription,
          title,
          body,
          url: chosenUrl.startsWith('./') ? chosenUrl : `./${chosenUrl}`
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        status.textContent = 'Self-test Web Push sent to this phone! 🔔 Check your notifications.';
      } else {
        status.textContent = `Push test failed: ${data.error || `HTTP ${res.status}`}`;
      }
    } catch (err) {
      status.textContent = err?.message || 'Self-test failed.';
    }
  });

  document.getElementById('ln-copy-sub-btn').addEventListener('click', async () => {
    const status = document.getElementById('ln-status');
    if (!partnerPushSub) {
      status.textContent = 'Partner has not tapped Allow Alerts on her phone yet.';
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(partnerPushSub, null, 2));
      status.textContent = 'Copied partner PushSubscription JSON (save to .partner-sub.json for PC script).';
    } catch (_) {
      status.textContent = 'Clipboard blocked — partner subscription is already synced in Firestore.';
    }
  });

  document.getElementById('ln-send-btn').addEventListener('click', async () => {
    const btn = document.getElementById('ln-send-btn');
    const status = document.getElementById('ln-status');
    const title = document.getElementById('ln-title-input').value;
    const body = document.getElementById('ln-body-input').value;

    btn.disabled = true;
    btn.style.opacity = '0.7';
    status.textContent = 'Sending notification...';
    try {
      const res = await sendLovePhoneNotification({ title, body, url: chosenUrl });
      if (res.webPushOk && res.firestoreOk) {
        status.textContent = 'Lock-screen Web Push + Live App alert sent! 🔔❤️';
      } else if (res.firestoreOk && !res.hasPartnerSub) {
        status.textContent = 'Sent live inside app! (Ask her to tap "Allow Alerts" on her phone once for lock-screen push.)';
      } else if (res.firestoreOk) {
        status.textContent = `Sent live inside app! (${res.webPushDetail})`;
      } else {
        status.textContent = 'Sign in via lock.html so Firebase can deliver to her phone.';
      }
    } catch (err) {
      status.textContent = err?.message || 'Could not send notification.';
    } finally {
      btn.disabled = false;
      btn.style.opacity = '1';
    }
  });
}

export function openLoveNotifierModal(preset = {}) {
  ensureModalBuilt();
  const modal = document.getElementById('bakudi-send-alert-modal');
  if (preset.title) document.getElementById('ln-title-input').value = preset.title;
  if (preset.body) document.getElementById('ln-body-input').value = preset.body;
  document.getElementById('ln-status').textContent = '';
  updatePartnerBadgeUI();
  modal.style.display = 'flex';
  requestAnimationFrame(() => modal.classList.add('is-open'));
}

window.openLoveNotifierModal = openLoveNotifierModal;
window.sendLovePhoneNotification = sendLovePhoneNotification;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupReceivers);
} else {
  setupReceivers();
}
