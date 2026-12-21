// Sends a push notification to every phone subscribed for a trip.
// Phones call POST /api/notify { trip: 'trips/<id>', title, body, tag, exclude }.
// Needs Vercel env vars VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (and the existing VITE_FIREBASE_DATABASE_URL).
import webpush from 'web-push';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  const dbUrl = (process.env.FIREBASE_DATABASE_URL || process.env.VITE_FIREBASE_DATABASE_URL || '').replace(/\/$/, '');
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !dbUrl) return res.status(503).json({ error: 'push not configured' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const trip = String(body.trip || '');
  if (!/^trips\/[a-z0-9_]+$/.test(trip)) return res.status(400).json({ error: 'bad trip' });
  const title = String(body.title || 'Herbtown').slice(0, 80);
  const text = String(body.body || '').slice(0, 200);
  const tag = String(body.tag || '').slice(0, 80);

  webpush.setVapidDetails('https://htown-classic.vercel.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const subs = (await (await fetch(`${dbUrl}/${trip}/push.json`)).json()) || {};
  const payload = JSON.stringify({ title, body: text, tag });
  let sent = 0;
  await Promise.all(Object.entries(subs).map(async ([id, s]) => {
    if (!s?.sub || id === body.exclude) return;
    try {
      await webpush.sendNotification(s.sub, payload, { TTL: 3600 });
      sent += 1;
    } catch (e) {
      // Phone unsubscribed or app deleted: drop it
      if (e.statusCode === 404 || e.statusCode === 410) await fetch(`${dbUrl}/${trip}/push/${id}.json`, { method: 'DELETE' });
    }
  }));
  return res.status(200).json({ sent });
}
