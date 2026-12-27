/**
 * 全能通用计分板 — 领域类型定义（Local-First + 不可变流水账）
 */

export interface ScorePlayer {
  id: string;
  name: string;
  color: string;
  active: boolean;
  avatarUrl?: string;
  clientId?: string;
}

export interface BaseScoreEvent {
  id: string;
  actor: string;
  note?: string;
  createdAt: number;
}

export interface DeltaScoreEvent extends BaseScoreEvent {
  type: 'delta';
  playerId: string;
  amount: number;
}

export interface TransferScoreEvent extends BaseScoreEvent {
  type: 'transfer';
  fromPlayerIds: string[];
  toPlayerId: string;
  amountPerFrom: number;
}

export interface BatchScoreEvent extends BaseScoreEvent {
  type: 'batch';
  deltas: Record<string, number>;
}

export interface ResetScoreEvent extends BaseScoreEvent {
  type: 'reset';
}

export interface UndoScoreEvent extends BaseScoreEvent {
  type: 'undo';
  targetEventId: string;
}

export type ScoreEvent =
  | DeltaScoreEvent
  | TransferScoreEvent
  | BatchScoreEvent
  | ResetScoreEvent
  | UndoScoreEvent;

export type SyncMode = 'local' | 'lan' | 'cloud';
export type SyncConnectionState =
  | 'local'
  | 'lan-searching'
  | 'lan-live'
  | 'connecting'
  | 'live'
  | 'polling'
  | 'offline';

export interface ScoreSession {
  id: string;
  roomCode: string | null;
  title: string;
  initialScore: number;
  quickSteps: number[];
  players: ScorePlayer[];
  events: ScoreEvent[];
  syncMode: SyncMode;
  hostClientId: string;
  createdAt: number;
  updatedAt: number;
  archived?: boolean;
  /** Keep both sides of a same-id mismatch until the user reviews the server record. */
  conflicts?: { local: ScoreEvent; remote: ScoreEvent; localUndo?: ScoreEvent[]; reviewed?: boolean }[];
  /** 离线待补发到云端的流水事件 ID 列表（持久化在本地，联网/重连后自动补推） */
  pendingEventIds?: string[];
  /** 本地房间元信息（加人/改名/改步长）是否有未同步到远端的待补发变更 */
  metaDirty?: boolean;
}

export interface PlayerStanding {
  player: ScorePlayer;
  score: number;
  deltaFromInitial: number;
  rank: number;
  isLeader: boolean;
}

export interface SettlementTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amount: number;
}

export interface HistoryRow {
  event: ScoreEvent;
  summary: string;
  isUndone: boolean;
  canUndo: boolean;
}

export interface BoardState {
  standings: PlayerStanding[];
  scoreMap: Record<string, number>;
  activeEventCount: number;
  history: HistoryRow[];
  lastUndoableEventId: string | null;
  netDeltaSum: number;
  isZeroSum: boolean;
  settlement: SettlementTransfer[];
}
