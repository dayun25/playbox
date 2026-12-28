import { rpc } from '@/shared/utils/rpc';
import { getMemfireConfig } from '@/shared/utils/memfireConfig';
import { readStorage, removeStorage, writeStorage } from '@/shared/utils/storage';
import { roomStorageKey } from '@/shared/utils/cloudConfig';
export interface Seat {
  id: string;
  name: string;
  avatar?: string;
  host: boolean;
  alive: boolean;
  voted: boolean;
  eliminatedRole?: '卧底' | '平民' | null;
  word: string | null;
  spy: boolean | null;
}
export interface Session {
  code: string;
  ticket: string;
}
export type GameMode = 'classic' | 'informed' | 'blank';
export interface VoteRound {
  retired?: boolean;
  victimRole?: '卧底' | '平民' | null;
  outcome: string;
  winner: string | null;
  tally: { name: string; count: number }[];
  ballots?: { from: string; to: string }[];
}
export interface Room extends Session {
  revision?: number;
  presence?: Record<string, 'away' | 'offline'>;
  signal?: string;
  rosterTag?: string;
  spyCount?: number;
  revealVotes?: boolean;
  voteHistory?: VoteRound[];
  mode?: GameMode;
  myRole?: 'spy' | 'civilian' | null;
  etag: string;
  players: Seat[];
  me: string;
  turn: number;
  phase: 'playing' | 'waiting' | 'finished';
  word: string | null;
  notice: string;
  winner: string | null;
}
interface VoteDelta {
  revision?: number;
  presence?: Room['presence'];
  votedIds: string[];
  etag: string;
  turn: number;
  rosterTag: string;
}
const avatarKey = roomStorageKey('party_last_avatars_v1');
type ThumbnailCache = {
  code: string;
  rosterTag: string;
  expires: number;
  images: Record<string, string>;
};
export function clearRoomAvatars() {
  removeStorage(avatarKey);
}
function previousAvatars(code?: string) {
  const cache = readStorage<ThumbnailCache | null>(avatarKey, null);
  if (!cache || cache.code !== code || !cache.rosterTag || !cache.images || !(cache.expires > Date.now()))
    return null;
  return cache;
}
// Only for a healthy subscription. Notifications and manual reads bypass this timer.
export function roomCheckInterval(phase: Room['phase']) {
  return phase === 'playing' ? 5000 : 30000;
}

export function roomVibration(previous: Room | undefined, next: Room) {
  if (previous?.phase !== 'playing' || previous.code !== next.code || previous.me !== next.me) return;
  if (next.phase === 'finished') return 'gameOver';
  if (next.phase === 'playing' && next.turn > previous.turn && next.notice) return 'tap';
}

export function mergeRoomUpdate(
  base: Room | undefined,
  update: (Room & { cachedAvatars?: boolean; historyBase?: number }) | VoteDelta,
): Room {
  if (!('votedIds' in update) && update.historyBase) {
    if (
      !base?.voteHistory ||
      update.historyBase !== base.voteHistory.length ||
      base.ticket !== update.ticket ||
      base.rosterTag !== update.rosterTag ||
      !update.voteHistory ||
      update.turn - base.turn !== update.voteHistory.length
    )
      throw new Error('投票记录不连续，请刷新后再试');
    update = { ...update, voteHistory: [...base.voteHistory, ...update.voteHistory] };
  }
  if (!('votedIds' in update) && !update.cachedAvatars) return update;
  if (!base?.rosterTag || update.rosterTag !== base.rosterTag)
    throw new Error('玩家名单有变化，请刷新后再试');
  if ('votedIds' in update) {
    const ids = new Set(update.votedIds);
    if (
      base.phase !== 'playing' ||
      update.turn !== base.turn ||
      base.players.filter((p) => p.alive && ids.has(p.id)).length !== ids.size
    )
      throw new Error('投票进度有变化，请刷新后再试');
    return {
      ...base,
      etag: update.etag,
      revision: update.revision,
      presence: update.presence,
      players: base.players.map((p) => (p.voted === ids.has(p.id) ? p : { ...p, voted: ids.has(p.id) })),
    };
  }
  const avatars = new Map(base.players.map((p) => [p.id, p.avatar]));
  if (update.players.some((p) => !avatars.has(p.id))) throw new Error('玩家资料有更新，请刷新后再试');
  return { ...update, players: update.players.map((p) => ({ ...p, avatar: avatars.get(p.id) })) };
}

export function eliminatedLabel(p: Seat, room: Room, showRole: boolean) {
  if (!showRole || p.alive) return '× 出局';
  const role = p.eliminatedRole ?? (room.spyCount && room.spyCount > 1 ? null : '平民');
  return role ? '× 出局 · ' + role : '× 出局';
}
// Within one turn votes are immutable. A reset or a completed ballot increments turn.
export function isOlderSnapshot(current: Room, next: Room) {
  if (current.code !== next.code || current.me !== next.me) return false;
  if (current.revision !== undefined && next.revision !== undefined && next.revision < current.revision)
    return true;
  if (current.turn !== next.turn) return next.turn < current.turn;
  return (
    current.phase === 'playing' &&
    current.players.some(
      (p) => p.voted && !next.players.some((other) => other.id === p.id && other.voted),
    )
  );
}
export type Action =
  | 'create'
  | 'join'
  | 'profile'
  | 'read'
  | 'kick'
  | 'retire'
  | 'leave'
  | 'close'
  | 'start'
  | 'vote'
  | 'reset';
export async function requestRoom(
  action: Action,
  params: Partial<Session> & {
    turn?: number;
    target?: string;
    name?: string;
    avatar?: string;
    mode?: GameMode;
    spyCount?: number | 'auto';
    revealVotes?: boolean;
    theme?: string;
    question?: number;
    etag?: string;
  },
  base?: Room,
  allowCache = true,
): Promise<Room | { left: true } | { unchanged: true }> {
  // Only cache thumbnails. A reload still obtains its entire game state from the server.
  const cache =
    allowCache && action === 'read' && !base && params.turn === undefined
      ? previousAvatars(params.code)
      : null;
  const update = await rpc<
    (Room & { cachedAvatars?: boolean }) | VoteDelta | { left: true } | { unchanged: true }
  >(getMemfireConfig(), 'party', {
    action,
    ...params,
    ...(cache ? { rosterTag: cache.rosterTag } : {}),
    ...(base?.rosterTag
      ? { rosterTag: base.rosterTag, baseTurn: base.turn, historyLength: base.voteHistory?.length }
      : {}),
  });
  if ('left' in update || 'unchanged' in update) return update;
  if (cache && !('votedIds' in update) && update.cachedAvatars) {
    if (
      cache.rosterTag !== update.rosterTag ||
      update.players.some((p) => typeof cache.images[p.id] !== 'string')
    ) {
      clearRoomAvatars();
      return requestRoom('read', params, undefined, false);
    }
    return { ...update, players: update.players.map((p) => ({ ...p, avatar: cache.images[p.id] })) };
  }
  const result = mergeRoomUpdate(base, update);
  if (result.rosterTag && result.rosterTag !== base?.rosterTag) {
    writeStorage<ThumbnailCache>(avatarKey, {
      code: result.code,
      rosterTag: result.rosterTag,
      expires: Date.now() + 6 * 3600000,
      images: Object.fromEntries(result.players.map((p) => [p.id, p.avatar || ''])),
    });
  }
  return result;
}
