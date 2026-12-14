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
export interface Room extends Session {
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
