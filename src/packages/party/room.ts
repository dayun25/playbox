import { rpc } from '@/shared/utils/rpc';
import { getMemfireConfig } from '@/shared/utils/memfireConfig';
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
  victimRole?: '卧底' | '平民' | null;
  outcome: string;
  winner: string | null;
  tally: { name: string; count: number }[];
  ballots?: { from: string; to: string }[];
}
export interface Room extends Session {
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
  votedIds: string[];
  etag: string;
  turn: number;
  rosterTag: string;
}
// Only for a healthy subscription. Notifications and manual reads bypass this timer.
export function roomCheckInterval(phase: Room['phase']) {
  return phase === 'playing' ? 5000 : 30000;
}
export function mergeRoomUpdate(base: Room | undefined, update: (Room & { cachedAvatars?: boolean }) | VoteDelta): Room {
  if (!('votedIds' in update) && !update.cachedAvatars) return update;
  if (!base?.rosterTag || update.rosterTag !== base.rosterTag)
    throw new Error('名单已变化，正在重新同步');
  if ('votedIds' in update) {
    const ids = new Set(update.votedIds);
    if (base.phase !== 'playing' || update.turn !== base.turn ||
        base.players.filter(p => p.alive && ids.has(p.id)).length !== ids.size)
      throw new Error('投票轮次不一致，正在重新同步');
    return { ...base, etag: update.etag, players: base.players.map(p =>
      p.voted === ids.has(p.id) ? p : { ...p, voted: ids.has(p.id) }) };
  }
  const avatars = new Map(base.players.map(p => [p.id, p.avatar]));
  if (update.players.some(p => !avatars.has(p.id))) throw new Error('头像缓存失效，正在重新同步');
  return { ...update, players: update.players.map(p => ({ ...p, avatar: avatars.get(p.id) })) };
}

export function eliminatedLabel(p: Seat, room: Room, showRole: boolean) {
  if (!showRole || p.alive) return '× 出局';
  const role = p.eliminatedRole ?? (room.spyCount && room.spyCount > 1 ? null : '平民');
  return role ? '× 出局 · ' + role : '× 出局';
}
// Within one turn votes are immutable. A reset or a completed ballot increments turn.
export function isOlderSnapshot(current: Room, next: Room) {
  if (current.code !== next.code || current.me !== next.me) return false;
  if (current.turn !== next.turn) return next.turn < current.turn;
  return current.phase === 'playing' && current.players.some(
    p => p.voted && !next.players.some(other => other.id === p.id && other.voted),
  );
}
export type Action =
  'create' | 'join' | 'profile' | 'read' | 'kick' | 'leave' | 'close' | 'start' | 'vote' | 'reset';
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
) {
  const update = await rpc<Room | VoteDelta | { left: true } | { unchanged: true }>(getMemfireConfig(), 'party', {
    action,
    ...params,
    ...(base?.rosterTag ? { rosterTag: base.rosterTag, baseTurn: base.turn } : {}),
  });
  return 'left' in update || 'unchanged' in update ? update : mergeRoomUpdate(base, update);
}
