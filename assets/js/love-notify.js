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

function showFloatingLoveBanner({ title, body, url = 'index.html', senderName = 'Rishi' }) {
  let banner = document.getElementById('bakudi-live-notify-toast');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'bakudi-live-notify-toast';
    banner.style.cssText = [
      'position:fixed',
      'top:16px',
      'left:50%',
      'transform:translate(-50%, -140%)',
      'z-index:10050',
      'width:min(92vw, 400px)',
      'background:rgba(20, 10, 18, 0.92)',
      'backdrop-filter:blur(18px)',
      '-webkit-backdrop-filter:blur(18px)',
      'border:1px solid rgba(255, 117, 140, 0.45)',
      'border-radius:20px',
      'padding:14px 16px',
      'color:#f8f0f2',
      'box-shadow:0 18px 45px rgba(209, 36, 80, 0.35)',
      'font-family:Quicksand, sans-serif',
      'display:flex',
      'align-items:center',
      'gap:12px',
      'transition:transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease',
      'opacity:0',
      'cursor:pointer'
    ].join(';');
    document.body.appendChild(banner);
  }

  banner.innerHTML = `
    <div style="width:40px;height:40px;border-radius:999px;background:linear-gradient(135deg,#d12450,#ff758c);display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:18px;">💌</div>
    <div style="flex:1;min-width:0;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#ffb7c5;">${escapeHtml(senderName)} · Just now</div>
      <div style="font-size:14px;font-weight:700;color:#ffffff;margin-top:1px;">${escapeHtml(title)}</div>
      <div style="font-size:12px;color:rgba(255,255,255,0.8);margin-top:2px;line-height:1.35;">${escapeHtml(body)}</div>
    </div>
    <button type="button" id="bakudi-toast-close" aria-label="Close alert" style="width:28px;height:28px;border-radius:999px;background:rgba(255,255,255,0.12);border:none;color:#fff;cursor:pointer;font-size:15px;flex-shrink:0;">×</button>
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
    el.textContent = 'Partner phone is subscribed for lock-screen push 🟢';
    el.style.color = '#86efac';
  } else {
    el.textContent = 'Waiting for partner to open site & tap Allow Alerts once 🟡';
    el.style.color = '#ffd096';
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

  const modal = document.createElement('div');
  modal.id = 'bakudi-send-alert-modal';
  modal.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:10040',
    'background:rgba(12, 6, 14, 0.72)',
    'backdrop-filter:blur(16px)',
    '-webkit-backdrop-filter:blur(16px)',
    'display:none',
    'align-items:center',
    'justify-content:center',
    'padding:16px',
    'font-family:Quicksand, sans-serif'
  ].join(';');

  modal.innerHTML = `
    <div style="width:100%;max-width:440px;background:rgba(28,16,28,0.96);border:1px solid rgba(255,117,140,0.35);border-radius:24px;padding:22px;color:#f8eef2;box-shadow:0 24px 64px rgba(0,0,0,0.55);max-height:92vh;overflow-y:auto;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="width:38px;height:38px;border-radius:12px;background:linear-gradient(135deg,#d12450,#ff758c);display:flex;align-items:center;justify-content:center;font-size:18px;">🔔</div>
          <div>
            <h3 style="margin:0;font-size:16px;font-weight:700;color:#fff;">Send Notification to Her Phone</h3>
            <p style="margin:0;font-size:11px;color:#ffb7c5;">Free Native Web Push + Live App · Zero 3rd-party apps</p>
          </div>
        </div>
        <button id="ln-close-btn" type="button" aria-label="Close" style="width:32px;height:32px;border-radius:999px;background:rgba(255,255,255,0.1);border:none;color:#fff;cursor:pointer;font-size:18px;">×</button>
      </div>

      <p id="ln-partner-ready" style="margin:0 0 12px;font-size:11.5px;font-weight:700;color:#ffd096;background:rgba(255,255,255,0.06);padding:8px 10px;border-radius:10px;">Checking partner push status...</p>

      <label style="display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:rgba(255,255,255,0.7);margin-bottom:4px;">Title</label>
      <input id="ln-title-input" type="text" value="From Rishi ❤️" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);color:#fff;font-size:13px;font-weight:600;margin-bottom:10px;outline:none;" />

      <label style="display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:rgba(255,255,255,0.7);margin-bottom:4px;">Message</label>
      <textarea id="ln-body-input" rows="3" placeholder="Write any message for her phone notification..." style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);color:#fff;font-size:13px;resize:vertical;margin-bottom:10px;outline:none;">Thinking of you right now, Bakudi! ❤️ Open our story when you see this ✨</textarea>

      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
        <button type="button" class="ln-preset" data-msg="Just wanted to remind you that I love you so much! ❤️" style="padding:5px 10px;border-radius:999px;background:rgba(255,117,140,0.16);border:1px solid rgba(255,117,140,0.3);color:#ffd6df;font-size:11px;font-weight:600;cursor:pointer;">I love you ❤️</button>
        <button type="button" class="ln-preset" data-msg="Come drive with me in our 3D Car Museum! 🚗💕" data-url="museum.html" style="padding:5px 10px;border-radius:999px;background:rgba(255,184,112,0.16);border:1px solid rgba(255,184,112,0.3);color:#ffe2be;font-size:11px;font-weight:600;cursor:pointer;">3D Car Invite 🚗</button>
        <button type="button" class="ln-preset" data-msg="Open our Anniversary surprises & love letter, my fiancé! 💍✨" data-url="anniversary.html" style="padding:5px 10px;border-radius:999px;background:rgba(255,117,140,0.16);border:1px solid rgba(255,117,140,0.3);color:#ffd6df;font-size:11px;font-weight:600;cursor:pointer;">Surprise 💍</button>
      </div>

      <button id="ln-send-btn" type="button" style="width:100%;padding:12px 16px;border-radius:14px;background:linear-gradient(135deg,#d12450,#ff6d1f);border:none;color:#fff;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 8px 24px rgba(209,36,80,0.35);">
        Send Notification to Her Phone Now 🔔
      </button>

      <p id="ln-status" style="margin:10px 0 0;font-size:12px;font-weight:600;color:#ffb7c5;min-height:18px;text-align:center;"></p>

      <div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <button id="ln-enable-browser-btn" type="button" style="padding:7px 12px;border-radius:10px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.18);color:#ffd6df;font-size:11px;font-weight:700;cursor:pointer;">Allow Alerts on This Phone</button>
        <button id="ln-test-self-btn" type="button" style="padding:7px 12px;border-radius:10px;background:rgba(134,239,172,0.16);border:1px solid rgba(134,239,172,0.35);color:#bbf7d0;font-size:11px;font-weight:700;cursor:pointer;">Test This Phone 🔔</button>
        <button id="ln-copy-sub-btn" type="button" style="padding:7px 10px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:rgba(255,255,255,0.75);font-size:11px;font-weight:600;cursor:pointer;">Copy Partner Sub JSON</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  updatePartnerBadgeUI();

  let chosenUrl = 'index.html';
  const close = () => { modal.style.display = 'none'; };
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.getElementById('ln-close-btn').addEventListener('click', close);

  modal.querySelectorAll('.ln-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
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
}

window.openLoveNotifierModal = openLoveNotifierModal;
window.sendLovePhoneNotification = sendLovePhoneNotification;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupReceivers);
} else {
  setupReceivers();
}
