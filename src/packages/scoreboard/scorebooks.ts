import { roomStorageKey } from '@/shared/utils/cloudConfig';
import { readStorage } from '@/shared/utils/storage';
import type { ScoreSession } from './types';

const legacyKey = 'playbox_score_sessions_v1';
export const scorebooksKey = roomStorageKey(legacyKey);
export const activeScorebookKey = roomStorageKey('playbox_score_active_id_v1');

export function loadScorebooks(): ScoreSession[] {
  const current = readStorage<ScoreSession[] | null>(scorebooksKey, null);
  if (current !== null || scorebooksKey === legacyKey) return current ?? [];
  // Old clients retain their original archive, including any unsent events.
  const previous = readStorage<ScoreSession[]>(legacyKey, []);
  if (!Array.isArray(previous)) return previous;
  return previous.map(s => s?.syncMode === 'cloud'
    ? { ...s, roomCode: null, syncMode: 'local', pendingEventIds: [], metaDirty: false }
    : s);
}
