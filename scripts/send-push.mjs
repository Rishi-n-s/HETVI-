/* scripts/send-push.mjs — 100% Free Local PC Web Push Sender (Zero Cloud Relay)
   Usage: node scripts/send-push.mjs "From Rishi ❤️" "Thinking of you!" [anniversary.html] */
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';

const root = process.cwd();
const keysPath = path.join(root, '.vapid-keys.json');
const subPath = path.join(root, '.partner-sub.json');

if (!fs.existsSync(keysPath)) {
  console.error('Missing .vapid-keys.json. Run VAPID generator first.');
  process.exit(1);
}
if (!fs.existsSync(subPath)) {
  console.error('Missing .partner-sub.json. Copy her subscription JSON from the Send Alert modal and save it to .partner-sub.json.');
  process.exit(1);
}

const keys = JSON.parse(fs.readFileSync(keysPath, 'utf8'));
const subscription = JSON.parse(fs.readFileSync(subPath, 'utf8'));
const title = process.argv[2] || 'From Rishi ❤️';
const body = process.argv[3] || 'Thinking of you right now, Bakudi! ❤️';
const url = process.argv[4] || './anniversary.html';

webpush.setVapidDetails('mailto:rishisolanki7319@gmail.com', keys.publicKey, keys.privateKey);
await webpush.sendNotification(subscription, JSON.stringify({
  title,
  body,
  url,
  tag: `bakudi-love-${Date.now()}`
}));
console.log('Push sent to phone!', { title, body });
