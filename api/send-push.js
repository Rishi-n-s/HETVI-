/* api/send-push.js — 100% Free Vercel Hobby Web Push Relay (Zero DB / Zero Card)
   Reads VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY from Vercel Environment Variables */
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';

function getVapidKeys() {
  let publicKey = process.env.VAPID_PUBLIC_KEY;
  let privateKey = process.env.VAPID_PRIVATE_KEY;

  if ((!publicKey || !privateKey) && fs.existsSync(path.join(process.cwd(), '.vapid-keys.json'))) {
    try {
      const local = JSON.parse(fs.readFileSync(path.join(process.cwd(), '.vapid-keys.json'), 'utf8'));
      publicKey = publicKey || local.publicKey;
      privateKey = privateKey || local.privateKey;
    } catch (_) {}
  }

  return { publicKey, privateKey };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const { publicKey, privateKey } = getVapidKeys();
  if (!publicKey || !privateKey) {
    return res.status(500).json({
      ok: false,
      error: 'Missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY environment variables on Vercel.'
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  const { subscription, title, body: msgBody, url } = body || {};

  if (!subscription || !subscription.endpoint || !subscription.keys) {
    return res.status(400).json({ ok: false, error: 'Missing valid Web Push subscription.' });
  }
  if (!msgBody) {
    return res.status(400).json({ ok: false, error: 'Missing notification message body.' });
  }

  try {
    webpush.setVapidDetails('mailto:rishisolanki7319@gmail.com', publicKey, privateKey);
    const payload = JSON.stringify({
      title: title || 'From Rishi ❤️',
      body: msgBody,
      url: url || './anniversary.html',
      tag: `bakudi-love-${Date.now()}`
    });
    await webpush.sendNotification(subscription, payload);
    return res.status(200).json({ ok: true });
  } catch (err) {
    const status = err?.statusCode || 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      ok: false,
      statusCode: status,
      error: err?.message || 'Push delivery failed'
    });
  }
}
