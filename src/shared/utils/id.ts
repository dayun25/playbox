import { readStorage, writeStorage } from './storage';

const CLIENT_ID_KEY = 'playbox_client_id_v1';
// 去除容易混淆的 0/O/1/I/L
const ROOM_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateId(prefix = 'id'): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`;
}

export function generateRoomCode(length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    out += ROOM_ALPHABET[idx];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function getOrCreateClientId(): string {
  const saved = readStorage<string>(CLIENT_ID_KEY, '');
  if (saved) return saved;
  const created = generateId('dev');
  writeStorage(CLIENT_ID_KEY, created);
  return created;
}
