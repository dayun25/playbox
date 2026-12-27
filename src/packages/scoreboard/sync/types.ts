import type { ScoreEvent, ScorePlayer, ScoreSession, SyncConnectionState } from '../types';

export interface CloudRoomMeta {
  management?: { host: boolean; accessId: string; memberId?: string; archived?: boolean; version?: number };
  roomCode: string;
  title: string;
  initialScore: number;
  quickSteps: number[];
  players: ScorePlayer[];
  hostClientId: string;
  updatedAt: number;
}

export interface RoomSyncPullResult {
  meta?: CloudRoomMeta;
  events: ScoreEvent[];
}

export interface RoomSubscribeHandlers {
  onError?: (message: string) => void;
  onEvents: (events: ScoreEvent[]) => void;
  /** Return false when a local edit prevents applying the received version. */
  onMetaUpdate: (meta: CloudRoomMeta) => void | boolean;
  onStatusChange: (state: SyncConnectionState) => void;
  onPeerCountChange?: (count: number) => void;
  /** 仅用于局域网模式下回应其他新加入设备获取当前完整房间状态 */
  getSessionSnapshot?: () => { meta: CloudRoomMeta; events: ScoreEvent[] } | null;
}

export interface RoomSyncAdapter {
  readonly name: string;
  isConfigured: () => boolean;
  leaveRoom?: (code: string) => Promise<void>;
  setArchived?: (code: string, archived: boolean, version: number) => Promise<CloudRoomMeta>;
  createRoom: (session: ScoreSession) => Promise<CloudRoomMeta>;
  fetchRoom: (
    roomCode: string,
    options?: { sinceTs?: number; sinceMetaTs?: number }
  ) => Promise<{ meta: CloudRoomMeta; events: ScoreEvent[] } | null>;
  pushEvents: (
    roomCode: string,
    events: ScoreEvent[],
    options?: { sinceTs?: number; sinceMetaTs?: number }
  ) => Promise<RoomSyncPullResult | void>;
  updateRoomMeta: (
    roomCode: string,
    meta: CloudRoomMeta,
    options?: { sinceTs?: number }
  ) => Promise<RoomSyncPullResult | void>;
  subscribe: (roomCode: string, handlers: RoomSubscribeHandlers) => () => void;
  /** 可选：通知订阅器刚刚发生过本地写入，重置智能轮询退避计时器 */
  notifyLocalActivity?: () => void;
  /** 可选：立刻手动拉取一次最新状态 */
  triggerManualSync?: () => Promise<void>;
}

export interface DiscoveredLanRoom {
  roomCode: string;
  title: string;
  playerCount: number;
  hostAddress: string;
  hostPort: number;
  lastSeenAt: number;
}
