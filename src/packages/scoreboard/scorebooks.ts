import { roomStorageKey } from '@/shared/utils/cloudConfig';
import { readStorage, removeStorage, writeStorage } from '@/shared/utils/storage';
import type { ScoreEvent, ScoreSession } from './types';

const legacyKey = 'playbox_score_sessions_v1';
export const scorebooksKey = roomStorageKey(legacyKey);
export const activeScorebookKey = roomStorageKey('playbox_score_active_id_v1');
const journalPrefix = scorebooksKey + ':unsent:';

// A second tab can overwrite the session snapshot while this tab is offline.
// Each pending operation therefore also owns an independent storage entry.
export function journalEvent(session: ScoreSession, event: ScoreEvent) {
  if (session.syncMode !== 'cloud' || !session.roomCode || typeof uni === 'undefined') return;
  writeStorage(journalPrefix + event.id, { sessionId: session.id, code: session.roomCode, event });
}

export function acknowledgeEvent(id: string) {
  if (typeof uni !== 'undefined') removeStorage(journalPrefix + id);
}

function restoreJournal(sessions: ScoreSession[]) {
  if (!Array.isArray(sessions) || typeof uni === 'undefined' || !uni.getStorageInfoSync) return sessions;
  let keys: string[];
  try {
    keys = uni.getStorageInfoSync().keys || [];
  } catch {
    return sessions;
  }
  for (const key of keys) {
    if (!key.startsWith(journalPrefix)) continue;
    const item = readStorage<{ sessionId: string; code: string; event: ScoreEvent } | null>(key, null);
    if (!item?.event?.id || key !== journalPrefix + item.event.id) continue;
    const s = sessions.find(
      (v) => v?.id === item.sessionId && v.roomCode === item.code && v.syncMode === 'cloud',
    );
    if (!s || !Array.isArray(s.events)) continue;
    if (!s.events.some((e) => e.id === item.event.id)) s.events.push(item.event);
    s.pendingEventIds ||= [];
    if (!s.pendingEventIds.includes(item.event.id)) s.pendingEventIds.push(item.event.id);
  }
  return sessions;
}

export function loadScorebooks(): ScoreSession[] {
  const current = readStorage<ScoreSession[] | null>(scorebooksKey, null);
  if (current !== null || scorebooksKey === legacyKey) return restoreJournal(current ?? []);
  // Old clients retain their original archive, including any unsent events.
  const previous = readStorage<ScoreSession[]>(legacyKey, []);
  if (!Array.isArray(previous)) return previous;
  return previous.map((s) =>
    s?.syncMode === 'cloud'
      ? { ...s, roomCode: null, syncMode: 'local', pendingEventIds: [], metaDirty: false }
      : s,
  );
}
