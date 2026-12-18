// Storage layer: Firebase Realtime Database when configured, otherwise a
// localStorage-backed stand-in (handy for local testing without touching
// the live trip data).
import { initializeApp } from 'firebase/app';
import { getDatabase, ref, onValue, set as fbSet } from 'firebase/database';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
};

export const usingFirebase = !!firebaseConfig.databaseURL;

let db = null;
if (usingFirebase) {
  db = getDatabase(initializeApp(firebaseConfig));
}

// ---------- local fallback ----------
const LS_KEY = 'herbtown-local-db';
const listeners = new Set(); // { path, cb }

const readLocal = () => {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
};
const getAt = (obj, parts) => parts.reduce((o, k) => (o == null ? undefined : o[k]), obj);
const setAt = (obj, parts, value) => {
  if (parts.length === 0) return value ?? {};
  const [head, ...rest] = parts;
  const base = obj && typeof obj === 'object' ? { ...obj } : {};
  const next = setAt(base[head], rest, value);
  if (next == null || (typeof next === 'object' && !Array.isArray(next) && Object.keys(next).length === 0)) {
    delete base[head];
  } else {
    base[head] = next;
  }
  return base;
};
const splitPath = (path) => path.split('/').filter(Boolean);
const notifyLocal = () => {
  const data = readLocal();
  listeners.forEach(({ path, cb }) => cb(getAt(data, splitPath(path)) ?? null));
};
if (!usingFirebase && typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === LS_KEY) notifyLocal(); });
}

// ---------- public API ----------
export function subscribe(path, cb, onError) {
  if (usingFirebase) {
    return onValue(ref(db, path), (snap) => cb(snap.val()), onError);
  }
  const entry = { path, cb };
  listeners.add(entry);
  setTimeout(() => cb(getAt(readLocal(), splitPath(path)) ?? null), 0);
  return () => listeners.delete(entry);
}

// Write a value at a path; null/undefined/empty removes it.
export async function write(path, value) {
  const empty = value == null || value === '' ||
    (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) ||
    (Array.isArray(value) && value.length === 0);
  if (usingFirebase) {
    await fbSet(ref(db, path), empty ? null : value);
    return;
  }
  const next = setAt(readLocal(), splitPath(path), empty ? null : value);
  localStorage.setItem(LS_KEY, JSON.stringify(next));
  notifyLocal();
}
