import { rpc } from '@/shared/utils/rpc';
import { getMemfireConfig } from '@/shared/utils/memfireConfig';
export interface Seat {
  id: string;
  name: string;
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
export interface Room extends Session {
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
  params: Partial<Session> & { turn?: number; target?: string; name?: string; etag?: string },
) {
  return rpc<Room | {left:true} | {unchanged:true}>(getMemfireConfig(), 'party', { action, ...params });
}
