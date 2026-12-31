import { defineStore } from 'pinia';
import { recordFault } from '@/shared/utils/diagnostics';
import { normalizeNickname } from '@/shared/utils/nickname';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import { generateId, getOrCreateClientId, normalizeRoomCode } from '@/shared/utils/id';
import { getActiveCloudProviderLabel, roomStorageKey } from '@/shared/utils/cloudConfig';
import { loadScorebooks, scorebooksKey, activeScorebookKey, journalEvent, acknowledgeEvent } from './scorebooks';
import {
  computeBoardState,
  createSession,
  decodeSessionSnapshot,
  mergeEvents,
  mergePlayers,
  MIN_PLAYERS,
  PLAYER_COLORS
} from './engine';
import { createCloudRouterAdapter } from './sync/cloudRouter';
import { createLanUdpAdapter, isLanUdpSupported } from './sync/lanUdp';
import type { CloudRoomMeta, RoomSyncAdapter } from './sync/types';
import type {
  BoardState,
  ScoreEvent,
  ScoreSession,
  SyncConnectionState,
  SyncMode
} from './types';

const ROOM_PLAYER_MAP_KEY = roomStorageKey('playbox_room_player_map_v1');
const MAX_ROOM_PLAYER_BINDINGS = 50;

export function sortedSessions(sessions: ScoreSession[]): ScoreSession[] {
  return sessions
    .filter((s) => s?.id && Array.isArray(s.players) && Array.isArray(s.events))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function readRoomPlayerMap(): Record<string, string> {
  const raw = readStorage<Record<string, string>>(ROOM_PLAYER_MAP_KEY, {});
  return raw && typeof raw === 'object' ? raw : {};
}

function saveRoomPlayerBinding(roomCode: string | null | undefined, playerId: string): void {
  const code = normalizeRoomCode(roomCode || '');
  if (!code || !playerId) return;
  const map = readRoomPlayerMap();
  if (map[code] === playerId) return;
  delete map[code];
  map[code] = playerId;
  const keys = Object.keys(map);
  if (keys.length > MAX_ROOM_PLAYER_BINDINGS) {
    for (const oldKey of keys.slice(0, keys.length - MAX_ROOM_PLAYER_BINDINGS)) {
      delete map[oldKey];
    }
  }
  writeStorage(ROOM_PLAYER_MAP_KEY, map);
}

export function resolveCurrentPlayerId(
  session: ScoreSession | null,
  clientId: string
): string | null {
  if (!session) return null;
  const activePlayers = session.players.filter((p) => p.active);
  if (activePlayers.length === 0) return null;

  // 1. 优先按浏览器/设备持久化 clientId 精确识别
  const byClientId = activePlayers.find((p) => p.clientId && p.clientId === clientId);
  if (byClientId) return byClientId.id;

  // 2. 其次按本浏览器保存的「房间号 -> 玩家ID」映射识别（防老数据或刷新丢失）
  if (session.roomCode) {
    const boundId = readRoomPlayerMap()[normalizeRoomCode(session.roomCode)];
    if (boundId) {
      const byBinding = activePlayers.find((p) => p.id === boundId);
      if (byBinding) return byBinding.id;
    }
  }

  // 3. 若本设备就是该房间的创建者，且首位玩家未绑定 clientId，自动识别为房主本人
  if (session.hostClientId && session.hostClientId === clientId && !activePlayers[0].clientId) {
    return activePlayers[0].id;
  }

  // 4. 纯本地单机模式兜底首位玩家
  if (session.syncMode === 'local') {
    return activePlayers[0].id;
  }

  return null;
}

let cloudSyncAdapter: RoomSyncAdapter = createCloudRouterAdapter();
let lanSyncAdapter: RoomSyncAdapter = createLanUdpAdapter();
let activeUnsubscribe: (() => void) | null = null;
let subscribedKey: string | null = null;
let subscriptionGeneration = 0;
const flushing = new WeakMap<ScoreSession, Promise<boolean>>();
const batchTimers = new WeakMap<ScoreSession, ReturnType<typeof setTimeout>>();
const metaRevision = new WeakMap<ScoreSession, number>();
function dirtyMeta(session: ScoreSession) {
  session.metaDirty = true;
  metaRevision.set(session, (metaRevision.get(session) || 0) + 1);
}
let lastMetaSelfHealAt = 0;

function markEventsPending(session: ScoreSession, eventIds: string[]) {
  const set = new Set(session.pendingEventIds || []);
  for (const id of eventIds) {
    if (id) set.add(id);
  }
  session.pendingEventIds = Array.from(set);
}

function clearPendingEvents(session: ScoreSession, eventIds: string[]) {
  if (!session.pendingEventIds || session.pendingEventIds.length === 0) return;
  const doneSet = new Set(eventIds);
  for (const id of session.pendingEventIds) if (doneSet.has(id)) acknowledgeEvent(id);
  const next = session.pendingEventIds.filter((id) => !doneSet.has(id));
  session.pendingEventIds = next.length > 0 ? next : undefined;
}

function mergeConfirmedEvents(session: ScoreSession, incoming: ScoreEvent[]) {
  const pending = new Set(session.pendingEventIds);
  if (pending.size) {
    const originals = new Map(session.events.filter(e => pending.has(e.id)).map(e => [e.id, e]));
    // Postgres JSONB may reorder object properties. An id alone is not an acknowledgement.
    const canonical = (event: ScoreEvent) => JSON.stringify(event, (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]))
        : value);
    for (const event of incoming) {
      const local = originals.get(event.id);
      if (local && canonical(local) !== canonical(event)) {
        session.conflicts ||= [];
        if (!session.conflicts.some(c => c.local.id === event.id))
          session.conflicts.push({ local, remote: event });
      }
    }
    const blocked = new Set(session.conflicts?.filter(c => !c.reviewed).map(c => c.local.id));
    incoming = incoming.filter(event => !blocked.has(event.id));
    clearPendingEvents(session, incoming.map(e => e.id));
  }
  session.events = mergeEvents(session.events, incoming);
}

export function setScoreSyncAdapter(adapter: RoomSyncAdapter): void {
  cloudSyncAdapter = adapter;
}

export function getScoreSyncAdapter(): RoomSyncAdapter {
  return cloudSyncAdapter;
}

export function setLanSyncAdapter(adapter: RoomSyncAdapter): void {
  lanSyncAdapter = adapter;
}

export function getLanSyncAdapter(): RoomSyncAdapter {
  return lanSyncAdapter;
}

function getAdapterForMode(mode: SyncMode): RoomSyncAdapter | null {
  if (mode === 'cloud') return cloudSyncAdapter;
  if (mode === 'lan') return lanSyncAdapter;
  return null;
}

function sessionToMeta(session: ScoreSession): CloudRoomMeta {
  return {
    roomCode: session.roomCode || '',
    title: session.title,
    initialScore: session.initialScore,
    quickSteps: session.quickSteps,
    players: session.players,
    hostClientId: session.hostClientId,
    updatedAt: session.updatedAt
  };
}

export const useScoreboardStore = defineStore('scoreboard', {
  state: () => {
    const rawSaved = loadScorebooks();
    const saved = Array.isArray(rawSaved) ? sortedSessions(rawSaved) : ([] as ScoreSession[]);
    const rawActiveId = readStorage<string | null>(activeScorebookKey, null);
    const activeId =
      rawActiveId && saved.some((s) => s.id === rawActiveId)
        ? rawActiveId
        : null;
    return {
      archiveDamaged: !Array.isArray(rawSaved) || saved.length !== rawSaved.length,
      saveFailed: false,
      management: undefined as CloudRoomMeta['management'],
      sessions: saved,
      activeSessionId: activeId,
      syncState: 'local' as SyncConnectionState,
      syncError: '',
      lanPeerCount: 0,
      manualSyncing: false
    };
  },

  getters: {
    canManage(): boolean {
      if (this.activeSession?.archived) return false;
      return this.activeSession?.syncMode !== 'cloud' || cloudSyncAdapter.name !== 'memfire-cloud' || !!this.management?.host;
    },
    activeSession(state): ScoreSession | null {
      if (!state.activeSessionId) return null;
      return state.sessions.find((s) => s.id === state.activeSessionId) || null;
    },
    currentRoom(): ScoreSession | null {
      const session = this.activeSession;
      return session?.roomCode && session.syncMode !== 'local' ? session : null;
    },
    activeBoard(): BoardState | null {
      const session = this.activeSession;
      if (!session) return null;
      return computeBoardState(session);
    },
    recentSessions(state): ScoreSession[] {
      return state.sessions
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },
    isCloudConfigured(): boolean {
      return cloudSyncAdapter.isConfigured();
    },
    isLanSupported(): boolean {
      return lanSyncAdapter.isConfigured() || isLanUdpSupported();
    },
    cloudProviderLabel(): string {
      return getActiveCloudProviderLabel();
    }
  },

  actions: {
    acceptServerEvent(id: string) {
      const session = this.activeSession;
      const conflict = session?.conflicts?.find(c => c.local.id === id && !c.reviewed);
      if (!session || !conflict) return;
      // An undo targeting the local event must never undo the unrelated server record.
      conflict.localUndo = session.events.filter(e => e.type === 'undo' && e.targetEventId === id &&
        session.pendingEventIds?.includes(e.id));
      const dependent = new Set(conflict.localUndo.map(e => e.id));
      conflict.reviewed = true;
      session.events = mergeEvents(session.events.filter(e => !dependent.has(e.id)), [conflict.remote]);
      clearPendingEvents(session, [id, ...dependent]);
      this.persist();
    },
    persist() {
      const trimmed = sortedSessions(this.sessions);
      this.sessions = trimmed;
      if (this.activeSessionId && !trimmed.some((s) => s.id === this.activeSessionId)) {
        this.activeSessionId = null;
      }
      if (this.archiveDamaged || !writeStorage(scorebooksKey, trimmed)) {
        this.saveFailed = true;
        recordFault('local', 'storage');
        this.syncError = this.archiveDamaged ? '本地存档异常，已保留原件' : '存储空间不足，本次变更尚未保存';
        if (typeof uni !== 'undefined') uni.showToast?.({ title: this.syncError, icon: 'none' });
        return;
      }
      this.saveFailed = false;
      writeStorage(activeScorebookKey, this.activeSessionId);
    },

    selectSession(id: string) {
      if (this.currentRoom && this.currentRoom.id !== id) return;
      const exists = this.sessions.some((s) => s.id === id);
      if (!exists) return;
      if (this.activeSessionId !== id) this.management = undefined;
      this.activeSessionId = id;
      this.persist();
    },

    startNewSession(input: {
      title?: string;
      playerCount: number;
      playerNames?: string[];
      playerAvatars?: string[];
      playerClientIds?: string[];
      initialScore?: number;
      quickSteps?: number[];
    }): ScoreSession {
      if (this.currentRoom) throw new Error('请先退出当前计分房间');
      const session = createSession({
        ...input,
        hostClientId: getOrCreateClientId()
      });
      this.sessions.unshift(session);
      this.activeSessionId = session.id;
      this.syncState = 'local';
      this.syncError = '';
      this.lanPeerCount = 0;
      const myCid = getOrCreateClientId();
      const firstPlayer = session.players.find((p) => p.active);
      if (firstPlayer && !firstPlayer.clientId) {
        firstPlayer.clientId = myCid;
      }
      this.persist();
      return session;
    },

    deleteSession(id: string) {
      const target = this.sessions.find(s => s.id === id);
      if (target?.pendingEventIds?.length || target?.metaDirty) {
        uni.showToast({ title: '还有未同步记录，请先联网同步', icon: 'none' });
        return;
      }
      this.sessions = this.sessions.filter((s) => s.id !== id);
      if (this.activeSessionId === id) {
        this.management = undefined;
        this.disconnectLiveSync();
        this.activeSessionId = null;
      }
      this.persist();
    },

    appendEvent(event: ScoreEvent) {
      const session = this.activeSession;
      if (!session || session.archived) return;
      const last = session.events[session.events.length - 1];
      if (last && event.createdAt <= last.createdAt && last.createdAt - event.createdAt < 1000)
        event = { ...event, createdAt: last.createdAt + 1 };
      session.events = mergeEvents(session.events, [event]);
      session.updatedAt = Date.now();

      const adapter = getAdapterForMode(session.syncMode);
      const isOnlineMode = Boolean(adapter && session.roomCode && adapter.isConfigured());
      if (isOnlineMode) {
        // 先入本地离线待发队列（Outbox），推送成功后再移出；断网失败则保留待联网自动补发
        markEventsPending(session, [event.id]);
        journalEvent(session, event);
      }
      this.persist();

      if (isOnlineMode && adapter && session.roomCode) {
        adapter.notifyLocalActivity?.();
        if (adapter.name !== 'memfire-cloud') void this.flushPendingOutbox(session.id);
        else if (!batchTimers.has(session) && !flushing.has(session)) {
          // A fixed window bounds delay even if the user continues tapping.
          batchTimers.set(session, setTimeout(() => {
            batchTimers.delete(session);
            void this.flushPendingOutbox(session.id);
          }, 120));
        }
      }
    },

    /**
     * 补发离线期间暂存在本地的待同步流水和未同步元信息（Outbox 自动重推）
     */
    async flushPendingOutbox(sessionId?: string): Promise<boolean> {
      const targetId = sessionId || this.activeSessionId;
      const session = targetId ? this.sessions.find((s) => s.id === targetId) : null;
      if (!session || !session.roomCode || session.syncMode === 'local' || session.archived) return false;
      const adapter = getAdapterForMode(session.syncMode);
      if (!adapter || !adapter.isConfigured()) return false;
      clearTimeout(batchTimers.get(session));
      batchTimers.delete(session);
      const running = flushing.get(session);
      if (running) return running;
      if (!session.metaDirty && !session.pendingEventIds?.length) return false;
      const code = session.roomCode;
      const drain = async () => {
        try {
          while (session.roomCode === code && !session.archived && this.sessions.includes(session)) {
            if (session.metaDirty) {
              const rev = metaRevision.get(session);
              const meta = sessionToMeta(session);
              await adapter.updateRoomMeta(code, {
                ...meta, players: meta.players.map(p => ({ ...p })), quickSteps: [...meta.quickSteps],
                updatedAt: Date.now()
              });
              if (rev !== metaRevision.get(session)) continue;
              session.metaDirty = undefined;
              this.persist();
            }
            if (!session.pendingEventIds?.length) break;
            // Browser storage can enumerate recovered journal entries in any order.
            // Send an undo only after its target, including across batch boundaries.
            const byId = new Map(session.events.map(e => [e.id, e]));
            const blocked = new Set(session.conflicts?.filter(c => !c.reviewed).map(c => c.local.id));
            const remaining = new Set(session.pendingEventIds);
            const ids: string[] = [];
            for (const id of remaining) {
              const event = byId.get(id);
              if (blocked.has(id) || (event?.type === 'undo' && remaining.has(event.targetEventId))) continue;
              ids.push(id);
              remaining.delete(id);
              if (ids.length === 50) break;
            }
            if (!ids.length) throw new Error('存在同号流水，请核对');
            const batch = ids.map(id => byId.get(id));
            if (batch.some(e => !e)) throw new Error('有待同步流水缺失，请保留本地账本');
            await adapter.pushEvents(code, batch as ScoreEvent[]);
            clearPendingEvents(session, ids);
            this.persist();
          }
          if (this.activeSessionId === targetId && !this.saveFailed && !session.pendingEventIds?.length) this.syncError = '';
          return true;
        } catch (err) {
          if (this.activeSessionId === targetId)
            this.syncError = err instanceof Error ? err.message : '同步失败，已保留待发记录';
          return false;
        } finally {
          flushing.delete(session);
        }
      };
      // Register before calling adapters, which may synchronously notify the store.
      let finish!: (ok: boolean) => void;
      const task = new Promise<boolean>(resolve => { finish = resolve; });
      flushing.set(session, task);
      void drain().then(finish);
      return task;
    },

    addDelta(playerId: string, amount: number, actor = '我', note?: string) {
      if (!Number.isFinite(amount) || amount === 0) return;
      this.appendEvent({
        id: generateId('ev'),
        type: 'delta',
        playerId,
        amount: Math.round(amount * 100) / 100,
        actor,
        note: note?.trim() || undefined,
        createdAt: Date.now()
      });
    },

    addTransfer(
      fromPlayerIds: string[],
      toPlayerId: string,
      amountPerFrom: number,
      actor = '我',
      note?: string
    ) {
      const validFroms = fromPlayerIds.filter((id) => id !== toPlayerId);
      if (validFroms.length === 0 || !Number.isFinite(amountPerFrom) || amountPerFrom <= 0) return;
      this.appendEvent({
        id: generateId('ev'),
        type: 'transfer',
        fromPlayerIds: validFroms,
        toPlayerId,
        amountPerFrom: Math.round(amountPerFrom * 100) / 100,
        actor,
        note: note?.trim() || undefined,
        createdAt: Date.now()
      });
    },

    /**
     * 核心记分：把分给别人（对方 +amount，自己 -amount，禁止给自己加分）
     */
    giveScore(
      fromPlayerId: string,
      toPlayerId: string,
      amount: number,
      actor = '我',
      note?: string
    ): boolean {
      if (this.activeSession?.archived) return false;
      if (!fromPlayerId || !toPlayerId || fromPlayerId === toPlayerId) return false;
      if (!Number.isFinite(amount) || amount <= 0) return false;
      this.addTransfer([fromPlayerId], toPlayerId, amount, actor, note);
      return true;
    },

    addBatch(deltas: Record<string, number>, actor = '我', note?: string) {
      const clean: Record<string, number> = {};
      let hasChange = false;
      for (const [pid, val] of Object.entries(deltas)) {
        if (Number.isFinite(val) && val !== 0) {
          clean[pid] = Math.round(val * 100) / 100;
          hasChange = true;
        }
      }
      if (!hasChange) return;
      this.appendEvent({
        id: generateId('ev'),
        type: 'batch',
        deltas: clean,
        actor,
        note: note?.trim() || undefined,
        createdAt: Date.now()
      });
    },

    undoEvent(targetEventId: string, actor = '我') {
      if (!targetEventId) return;
      this.appendEvent({
        id: generateId('ev'),
        type: 'undo',
        targetEventId,
        actor,
        createdAt: Date.now()
      });
    },

    resetRound(actor = '我') {
      this.appendEvent({
        id: generateId('ev'),
        type: 'reset',
        actor,
        createdAt: Date.now()
      });
    },

    syncMetaToCloud() {
      const session = this.activeSession;
      if (!session || !session.roomCode) return;
      const adapter = getAdapterForMode(session.syncMode);
      if (!adapter || !adapter.isConfigured()) return;

      dirtyMeta(session);
      this.persist();

      adapter.notifyLocalActivity?.();
      void this.flushPendingOutbox(session.id);
    },

    addPlayer(name: string, avatarUrl?: string, clientId?: string): string | null {
      const session = this.activeSession;
      if (!session || session.archived) return null;
      if (!this.canManage && clientId !== getOrCreateClientId()) return null;
      if (session.syncMode === 'cloud' && cloudSyncAdapter.name === 'memfire-cloud' && session.players.filter(p=>p.active).length >= 12) {
        if (typeof uni !== 'undefined') uni.showToast?.({title:'房间已满',icon:'none'});
        return null;
      }
      const clean = normalizeNickname(name) || `玩家${session.players.length + 1}`;
      const cleanAvatar = (avatarUrl || '').trim();
      const newId = generateId('p');
      session.players.push({
        id: newId,
        name: clean,
        color: PLAYER_COLORS[session.players.length % PLAYER_COLORS.length],
        active: true,
        ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
        ...(clientId ? { clientId } : {})
      });
      if (clientId && clientId === getOrCreateClientId() && session.roomCode) {
        saveRoomPlayerBinding(session.roomCode, newId);
      }
      session.updatedAt = Date.now();
      this.persist();
      this.syncMetaToCloud();
      return newId;
    },

    renamePlayer(playerId: string, name: string) {
      this.updatePlayerProfile(playerId, { name });
    },

    updatePlayerProfile(
      playerId: string,
      patch: { name?: string; avatarUrl?: string; clientId?: string }
    ) {
      const session = this.activeSession;
      if (!session || session.archived) return;
      if (!this.canManage && playerId !== this.management?.memberId) {
        if (typeof uni !== 'undefined') uni.showToast?.({ title: '旧席位请由房主修改', icon: 'none' });
        return;
      }
      const target = session.players.find((p) => p.id === playerId);
      if (!target) return;
      let changed = false;
      if (patch.name !== undefined) {
        const clean = normalizeNickname(patch.name);
        if (clean && clean !== target.name) {
          target.name = clean;
          changed = true;
        }
      }
      if (patch.avatarUrl !== undefined && patch.avatarUrl.trim() !== (target.avatarUrl || '')) {
        target.avatarUrl = patch.avatarUrl.trim() || undefined;
        changed = true;
      }
      if (patch.clientId !== undefined && patch.clientId !== target.clientId) {
        target.clientId = patch.clientId || undefined;
        changed = true;
      }
      if (!changed) return;
      session.updatedAt = Date.now();
      this.persist();
      this.syncMetaToCloud();
    },

    /**
     * 自动识别当前浏览器在本房间的玩家席位；
     * - 若已存在（重复进入或改名换头像），直接更新自己的席位，绝不重复建人
     * - 若不存在，则自动以当前浏览器 clientId 新增玩家并持久化房间映射
     */
    joinOrUpdateSelfProfile(input: {
      nickname: string;
      avatarUrl?: string;
    }): { ok: boolean; action: 'updated' | 'joined'; playerId?: string } {
      const session = this.activeSession;
      if (!session) return { ok: false, action: 'joined' };
      const myCid = getOrCreateClientId();
      const cleanName = normalizeNickname(input.nickname) || '好友';
      const cleanAvatar = (input.avatarUrl || '').trim();

      const existingId = resolveCurrentPlayerId(session, myCid);
      const existing = existingId
        ? session.players.find((p) => p.id === existingId && p.active)
        : undefined;

      if (existing) {
        this.updatePlayerProfile(existing.id, {
          name: cleanName,
          avatarUrl: cleanAvatar || existing.avatarUrl,
          clientId: myCid
        });
        saveRoomPlayerBinding(session.roomCode, existing.id);
        return { ok: true, action: 'updated', playerId: existing.id };
      }

      const addedId = this.addPlayer(cleanName, cleanAvatar, myCid);
      if (addedId) {
        saveRoomPlayerBinding(session.roomCode, addedId);
      }
      return { ok: !!addedId, action: 'joined', playerId: addedId || undefined };
    },

    claimOrJoinWithWechatProfile(input: {
      nickname: string;
      avatarUrl?: string;
      targetPlayerId?: string;
    }): { ok: boolean; action: 'claimed' | 'joined' } {
      const res = this.joinOrUpdateSelfProfile({
        nickname: input.nickname,
        avatarUrl: input.avatarUrl
      });
      return {
        ok: res.ok,
        action: res.action === 'updated' ? 'claimed' : 'joined'
      };
    },

    removePlayer(playerId: string): boolean {
      if (!this.canManage) return false;
      const session = this.activeSession;
      if (!session) return false;
      const activePlayers = session.players.filter((p) => p.active);
      if (activePlayers.length <= MIN_PLAYERS) return false;
      const target = session.players.find((p) => p.id === playerId);
      if (!target) return false;
      target.active = false;
      session.updatedAt = Date.now();
      this.persist();
      this.syncMetaToCloud();
      return true;
    },

    updateSessionSettings(patch: { title?: string; initialScore?: number; quickSteps?: number[] }) {
      if (!this.canManage) return;
      const session = this.activeSession;
      if (!session) return;
      if (patch.title !== undefined && patch.title.trim()) {
        session.title = patch.title.trim().slice(0, 16);
      }
      if (patch.initialScore !== undefined && Number.isFinite(patch.initialScore)) {
        session.initialScore = Math.round(patch.initialScore * 100) / 100;
      }
      if (patch.quickSteps && patch.quickSteps.length > 0) {
        const cleanSteps = patch.quickSteps.filter((n) => Number.isFinite(n) && n > 0).slice(0, 4);
        if (cleanSteps.length > 0) {
          session.quickSteps = cleanSteps;
        }
      }
      session.updatedAt = Date.now();
      this.persist();
      this.syncMetaToCloud();
    },

    async enableLanRoom(): Promise<{ ok: boolean; roomCode?: string; message?: string }> {
      const session = this.activeSession;
      if (!session) return { ok: false, message: '当前没有进行中的对局' };
      if (!lanSyncAdapter.isConfigured()) {
        return {
          ok: false,
          message: '当前运行环境不支持局域网 UDP，请在微信小程序真机中使用'
        };
      }
      try {
        this.disconnectLiveSync();
        this.syncState = 'lan-searching';
        this.syncError = '';
        this.lanPeerCount = 0;
        const meta = await lanSyncAdapter.createRoom(session);
        session.roomCode = meta.roomCode;
        session.syncMode = 'lan';
        session.updatedAt = Date.now();
        const myPlayerId = resolveCurrentPlayerId(session, getOrCreateClientId());
        if (myPlayerId) {
          saveRoomPlayerBinding(meta.roomCode, myPlayerId);
        }
        this.persist();
        this.connectLiveSync();
        return { ok: true, roomCode: meta.roomCode };
      } catch (err: unknown) {
        this.syncState = 'offline';
        const message = err instanceof Error ? err.message : '开启局域网房间失败';
        this.syncError = message;
        return { ok: false, message };
      }
    },

    async enableCloudRoom(): Promise<{ ok: boolean; roomCode?: string; message?: string }> {
      const session = this.activeSession;
      if (!session) return { ok: false, message: '当前没有进行中的对局' };
      if (!cloudSyncAdapter.isConfigured()) {
        return {
          ok: false,
          message: '尚未配置跨网云同步（可在首页右上角配置免费的支付宝云或 MemFire）'
        };
      }
      try {
        this.disconnectLiveSync();
        this.syncState = 'connecting';
        this.syncError = '';
        this.lanPeerCount = 0;
        const meta = await cloudSyncAdapter.createRoom(session);
        session.roomCode = meta.roomCode;
        session.syncMode = 'cloud';
        this.management = meta.management;
        if (meta.management && session.events.length) markEventsPending(session, session.events.map(e=>e.id));
        session.updatedAt = Date.now();
        const myPlayerId = resolveCurrentPlayerId(session, getOrCreateClientId());
        if (myPlayerId) {
          saveRoomPlayerBinding(meta.roomCode, myPlayerId);
        }
        this.persist();
        this.connectLiveSync();
        return { ok: true, roomCode: meta.roomCode };
      } catch (err: unknown) {
        this.syncState = 'offline';
        const message = err instanceof Error ? err.message : '开启跨网云房间失败';
        this.syncError = message;
        return { ok: false, message };
      }
    },

    upsertJoinedSession(
      code: string,
      mode: 'lan' | 'cloud',
      fetched: { meta: CloudRoomMeta; events: ScoreEvent[] }
    ): ScoreSession {
      this.management = fetched.meta.management;
      const existing = this.sessions.find((s) => s.roomCode === code && s.syncMode === mode);
      if (existing) {
        existing.archived = !!fetched.meta.management?.archived;
        existing.title = fetched.meta.title;
        existing.initialScore = fetched.meta.initialScore;
        existing.quickSteps = fetched.meta.quickSteps;
        const mergedPlayersRes = mergePlayers(existing.players, fetched.meta.players);
        existing.players = mergedPlayersRes.players;
        if (mergedPlayersRes.hasLocalOnlyPlayers && (!fetched.meta.management || fetched.meta.management.host)) {
          dirtyMeta(existing);
        }
        // 已在远端出现的事件从待发队列清除
        mergeConfirmedEvents(existing, fetched.events);
        existing.syncMode = mode;
        existing.updatedAt = Date.now();
        this.activeSessionId = existing.id;
        this.persist();
        this.connectLiveSync();
        void this.flushPendingOutbox(existing.id);
        return existing;
      }

      const created: ScoreSession = {
        archived: !!fetched.meta.management?.archived,
        id: generateId('sb'),
        roomCode: code,
        title: fetched.meta.title,
        initialScore: fetched.meta.initialScore,
        quickSteps: fetched.meta.quickSteps,
        players: fetched.meta.players,
        events: mergeEvents([], fetched.events),
        syncMode: mode,
        hostClientId: fetched.meta.hostClientId,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.sessions.unshift(created);
      this.activeSessionId = created.id;
      this.persist();
      this.connectLiveSync();
      return created;
    },

    async joinLanRoom(
      rawCode: string,
      fallbackSnapshot?: string
    ): Promise<{ ok: boolean; sessionId?: string; message?: string; usedFallback?: boolean }> {
      const code = normalizeRoomCode(rawCode);
      if (this.currentRoom) return this.resumeRoom(code, 'lan');
      if (code.length < 4) {
        return { ok: false, message: '请输入正确的房间号' };
      }
      if (!lanSyncAdapter.isConfigured()) {
        if (fallbackSnapshot) {
          const imported = this.importSharedSnapshot(fallbackSnapshot);
          if (imported) {
            return { ok: true, sessionId: imported.id, usedFallback: true };
          }
        }
        return { ok: false, message: '当前环境不支持局域网 UDP，请在微信小程序真机中使用' };
      }
      try {
        this.syncState = 'lan-searching';
        this.syncError = '';
        const fetched = await lanSyncAdapter.fetchRoom(code);
        if (!fetched) {
          if (fallbackSnapshot) {
            const imported = decodeSessionSnapshot(fallbackSnapshot, getOrCreateClientId());
            if (imported) {
              imported.roomCode = code;
              imported.syncMode = 'lan';
              this.sessions.unshift(imported);
              this.activeSessionId = imported.id;
              this.persist();
              this.connectLiveSync();
              return {
                ok: true,
                sessionId: imported.id,
                usedFallback: true,
                message: '已先加载分享快照，待同 Wi-Fi 后将自动连上同步'
              };
            }
          }
          this.syncState = 'local';
          return {
            ok: false,
            message: `未在同一 Wi-Fi/热点下搜索到房间 ${code}（请确认房主页面处于打开状态且在同一网络）`
          };
        }
        const joined = this.upsertJoinedSession(code, 'lan', fetched);
        return { ok: true, sessionId: joined.id };
      } catch (err: unknown) {
        this.syncState = 'offline';
        const message = err instanceof Error ? err.message : '加入局域网房间失败';
        this.syncError = message;
        return { ok: false, message };
      }
    },

    async joinCloudRoom(rawCode: string): Promise<{ ok: boolean; sessionId?: string; message?: string }> {
      const code = normalizeRoomCode(rawCode);
      if (this.currentRoom) return this.resumeRoom(code, 'cloud');
      if (code.length < 4) {
        return { ok: false, message: '请输入正确的房间号' };
      }
      if (!cloudSyncAdapter.isConfigured()) {
        return { ok: false, message: '尚未配置跨网云同步参数，无法连接云端房间' };
      }
      try {
        this.syncState = 'connecting';
        this.syncError = '';
        const fetched = await cloudSyncAdapter.fetchRoom(code);
        if (!fetched) {
          this.syncState = 'local';
          return { ok: false, message: `未找到云端房间 ${code}` };
        }
        const joined = this.upsertJoinedSession(code, 'cloud', fetched);
        return { ok: true, sessionId: joined.id };
      } catch (err: unknown) {
        this.syncState = 'offline';
        const message = err instanceof Error ? err.message : '加入云端房间失败';
        this.syncError = message;
        return { ok: false, message };
      }
    },

    resumeRoom(code: string, mode?: 'lan' | 'cloud') {
      const room = this.currentRoom;
      if (!room || room.roomCode !== code || (mode && mode !== room.syncMode))
        return { ok: false, message: '请先退出当前计分房间' };
      this.connectLiveSync();
      return { ok: true, sessionId: room.id, mode: room.syncMode as 'lan' | 'cloud' };
    },

    async switchRoomFromInvite(fromId: string, code: string, hint?: 'lan' | 'cloud', snapshot?: string) {
      if (this.currentRoom?.id !== fromId) throw new Error('当前房间已变更，请重新打开邀请');
      if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new Error('请输入正确的房间号');
      if (this.currentRoom.roomCode !== code || (hint && hint !== this.currentRoom.syncMode)) {
        await this.exitCurrentRoom();
      }
      return this.joinRoomAuto(code, hint, snapshot);
    },

    async joinRoomAuto(
      rawCode: string,
      hintMode?: 'lan' | 'cloud',
      fallbackSnapshot?: string
    ): Promise<{
      ok: boolean;
      sessionId?: string;
      mode?: 'lan' | 'cloud';
      message?: string;
      usedFallback?: boolean;
    }> {
      if (this.currentRoom) return this.resumeRoom(normalizeRoomCode(rawCode), hintMode);
      if (hintMode === 'lan') {
        const res = await this.joinLanRoom(rawCode, fallbackSnapshot);
        return res.ok ? { ...res, mode: 'lan' } : res;
      }
      if (hintMode === 'cloud') {
        const res = await this.joinCloudRoom(rawCode);
        return res.ok ? { ...res, mode: 'cloud' } : res;
      }

      // 自动探测：先尝试已配置的跨网云房间（速度快），若未找到或未配置云端，再尝试局域网 UDP
      if (cloudSyncAdapter.isConfigured()) {
        const cloudRes = await this.joinCloudRoom(rawCode);
        if (cloudRes.ok) {
          return { ...cloudRes, mode: 'cloud' };
        }
        if (lanSyncAdapter.isConfigured()) {
          const lanRes = await this.joinLanRoom(rawCode, fallbackSnapshot);
          if (lanRes.ok) {
            return { ...lanRes, mode: 'lan' };
          }
        }
        return cloudRes;
      }

      if (lanSyncAdapter.isConfigured()) {
        const lanRes = await this.joinLanRoom(rawCode, fallbackSnapshot);
        return lanRes.ok ? { ...lanRes, mode: 'lan' } : lanRes;
      }

      return {
        ok: false,
        message: '未配置云同步且当前环境不支持局域网 UDP'
      };
    },

    async setArchived(archived: boolean) {
      const s = this.activeSession;
      if (!s || this.saveFailed) throw new Error('请先保存账本');
      if (s.syncMode !== 'local') {
        const m = this.management;
        if (!s.roomCode || !m?.host || m.version === undefined || !cloudSyncAdapter.setArchived)
          throw new Error('仅在线房主可操作');
        if (archived && (s.metaDirty || s.pendingEventIds?.length))
          throw new Error('请先确认所有流水均已同步');
        const reply = await cloudSyncAdapter.setArchived(s.roomCode, archived, m.version);
        if (this.activeSessionId !== s.id || reply.management?.archived !== archived) return;
        if ((this.management?.version ?? 0) > (reply.management.version ?? 0)) return;
        this.management = reply.management;
      }
      s.archived = archived;
      this.persist();
      if (!archived) void this.flushPendingOutbox(s.id);
    },

    async exitCurrentRoom() {
      const room = this.currentRoom;
      if (!room) return;
      await this.flushPendingOutbox(room.id);
      if (room.pendingEventIds?.length || room.metaDirty || this.saveFailed)
        throw new Error('仍有未保存或未同步的记录，已保留当前房间');
      if (room.syncMode === 'cloud' && this.management && !this.management.host)
        await this.leaveCloudRoom();
      // Hosts retain their credentials and ledger, but stop auto-resuming the room.
      this.disconnectLiveSync();
      this.management = undefined;
      this.activeSessionId = null;
      this.syncState = 'local';
      this.persist();
    },

    async leaveCloudRoom() {
      const s = this.activeSession;
      if (!s?.roomCode || !this.management || this.management.host || !cloudSyncAdapter.leaveRoom) return;
      if (s.pendingEventIds?.length || s.metaDirty) throw new Error('仍有未同步变更，请先同步');
      this.disconnectLiveSync();
      try {
        await cloudSyncAdapter.leaveRoom(s.roomCode);
        s.roomCode = null;
        s.syncMode = 'local';
        this.management = undefined;
        this.syncState = 'local';
        this.persist();
      } catch (err) {
        this.connectLiveSync();
        throw err;
      }
    },

    async manualSyncNow(): Promise<boolean> {
      const session = this.activeSession;
      if (!session || !session.roomCode) return false;
      const adapter = getAdapterForMode(session.syncMode);
      if (!adapter || !adapter.isConfigured()) return false;
      if (this.manualSyncing) return false;

      this.manualSyncing = true;
      try {
        // 先补发本地离线未推的流水和玩家变更，再拉取远端最新状态
        await this.flushPendingOutbox(session.id);

        if (adapter.triggerManualSync) {
          await adapter.triggerManualSync();
        } else {
          const fetched = await adapter.fetchRoom(session.roomCode);
          if (fetched) {
            mergeConfirmedEvents(session, fetched.events);
            session.title = fetched.meta.title;
            session.initialScore = fetched.meta.initialScore;
            session.quickSteps = fetched.meta.quickSteps;
            const mergedPlayersRes = mergePlayers(session.players, fetched.meta.players);
            session.players = mergedPlayersRes.players;
            if (mergedPlayersRes.hasLocalOnlyPlayers) {
              dirtyMeta(session);
              void this.flushPendingOutbox(session.id);
            }
            session.updatedAt = Math.max(session.updatedAt, fetched.meta.updatedAt);
            this.persist();
          }
        }
        if (session.pendingEventIds?.length || session.metaDirty) {
          this.syncError ||= '仍有变更等待同步';
          return false;
        }
        return true;
      } catch (err: unknown) {
        this.syncError = err instanceof Error ? err.message : '手动同步失败';
        return false;
      } finally {
        this.manualSyncing = false;
      }
    },

    connectLiveSync() {
      const session = this.activeSession;
      if (!session || !session.roomCode || session.syncMode === 'local') {
        this.disconnectLiveSync();
        this.syncState = 'local';
        this.lanPeerCount = 0;
        return;
      }

      const adapter = getAdapterForMode(session.syncMode);
      if (!adapter || !adapter.isConfigured()) {
        this.disconnectLiveSync();
        this.syncState = 'local';
        return;
      }

      const key = `${session.syncMode}:${session.roomCode}`;
      if (subscribedKey === key && activeUnsubscribe) {
        return;
      }
      this.disconnectLiveSync();

      const targetSessionId = session.id;
      const roomCode = session.roomCode;
      subscribedKey = key;
      const generation = subscriptionGeneration;
      const active = () => generation === subscriptionGeneration && subscribedKey === key && this.activeSessionId === targetSessionId;

      activeUnsubscribe = adapter.subscribe(roomCode, {
        onError: (message) => { if (active()) this.syncError = message; },
        onEvents: (remoteEvents) => {
          if (!active()) return;
          const cur = this.sessions.find((s) => s.id === targetSessionId);
          if (!cur) return;
          const prevLen = cur.events.length;
          const prevPendingLen = cur.pendingEventIds?.length || 0;
          const conflicts = cur.conflicts?.length || 0;
          mergeConfirmedEvents(cur, remoteEvents);
          if (cur.events.length !== prevLen || (cur.pendingEventIds?.length || 0) !== prevPendingLen ||
              (cur.conflicts?.length || 0) !== conflicts) {
            cur.updatedAt = Date.now();
            this.persist();
          }
        },
        onMetaUpdate: (meta) => {
          if (!active() || (meta.management?.version ?? 0) < (this.management?.version ?? 0)) return false;
          const cur = this.sessions.find((s) => s.id === targetSessionId);
          if (!cur) return;
          this.management = meta.management;
          if (meta.management?.archived !== undefined) cur.archived = meta.management.archived;
          if (cur.metaDirty && meta.management && (meta.management.host ||
            cur.players.some(p => p.active && p.clientId === getOrCreateClientId() &&
              (p.id === meta.management?.memberId || !meta.players.some(remote => remote.id === p.id))))) return false;
          cur.title = meta.title;
          cur.initialScore = meta.initialScore;
          cur.quickSteps = meta.quickSteps;
          const mergedPlayersRes = mergePlayers(cur.players, meta.players);
          cur.players = mergedPlayersRes.players;
          cur.updatedAt = Math.max(cur.updatedAt, meta.updatedAt);

          // 并发进房自愈：若远端玩家列表丢掉了本机刚加入的新玩家，把合并后的并集回写云端收敛
          if (mergedPlayersRes.hasLocalOnlyPlayers && (!meta.management || meta.management.host)) {
            dirtyMeta(cur);
            this.persist();
            const now = Date.now();
            if (now - lastMetaSelfHealAt > 1500) {
              lastMetaSelfHealAt = now;
              void this.flushPendingOutbox(targetSessionId);
            }
            return;
          }
          this.persist();
        },
        onStatusChange: (status) => {
          if (!active()) return;
          this.syncState = status;
          if (status === 'live' || status === 'polling' || status === 'lan-live') {
            void this.flushPendingOutbox(targetSessionId);
          }
        },
        onPeerCountChange: (count) => {
          if (!active()) return;
          this.lanPeerCount = count;
        },
        getSessionSnapshot: () => {
          const cur = this.sessions.find((s) => s.id === targetSessionId);
          if (!cur) return null;
          return {
            meta: sessionToMeta(cur),
            events: cur.events
          };
        }
      });

      // 建连/切回前台时主动检查一次离线待发队列
      void this.flushPendingOutbox(targetSessionId);
    },

    disconnectLiveSync() {
      subscriptionGeneration++;
      if (activeUnsubscribe) {
        activeUnsubscribe();
        activeUnsubscribe = null;
      }
      subscribedKey = null;
      this.lanPeerCount = 0;
    },

    importSharedSnapshot(encoded: string): ScoreSession | null {
      if (this.currentRoom) return null;
      const imported = decodeSessionSnapshot(encoded, getOrCreateClientId());
      if (!imported) return null;
      this.sessions.unshift(imported);
      this.activeSessionId = imported.id;
      this.syncState = 'local';
      this.persist();
      return imported;
    }
  }
});
