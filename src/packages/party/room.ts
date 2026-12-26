import { rpc } from '@/shared/utils/rpc';
import { getMemfireConfig } from '@/shared/utils/memfireConfig';
export interface Seat {
  id: string;
  name: string;
  avatar?: string;
  host: boolean;
  alive: boolean;
  voted: boolean;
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
// Within one turn votes are immutable. A reset or a completed ballot increments turn.
export function isOlderSnapshot(current: Room, next: Room) {
  if (current.code !== next.code || current.me !== next.me) return false;
  if (current.turn !== next.turn) return next.turn < current.turn;
  return current.phase === 'playing' && current.players.some(
    p => p.voted && !next.players.some(other => other.id === p.id && other.voted),
  );
}
export type Action =
  'create' | 'join' | 'read' | 'kick' | 'leave' | 'close' | 'start' | 'vote' | 'reset';
export function requestRoom(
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
) {
  return rpc<Room | { left: true } | { unchanged: true }>(getMemfireConfig(), 'party', {
    action,
    ...params,
  });
}
