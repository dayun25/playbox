import { subscribeSignal } from '@/shared/utils/roomSignal';
export { toRealtimeWsUrl } from '@/shared/utils/roomSignal';
import { generateRoomCode, normalizeRoomCode, getOrCreateClientId } from '@/shared/utils/id';
import {
  getMemfireConfig,
  saveMemfireConfigOverride,
  type MemfireConfig,
} from '@/shared/utils/memfireConfig';
import { readStorage, writeStorage, removeStorage } from '@/shared/utils/storage';
import { rpc, pollDelay } from '@/shared/utils/rpc';
import type { ScoreEvent, ScoreSession } from '../types';
import type { CloudRoomMeta, RoomSyncAdapter, RoomSubscribeHandlers } from './types';
export { getMemfireConfig, saveMemfireConfigOverride, type MemfireConfig };
interface Access {
  ticket: string;
  host: boolean;
  accessId: string;
  signal: string;
}
interface Page extends Access {
  archived?: boolean;
  ok?: boolean;
  acceptedIds?: string[];
  playersTag?: string;
  meta: CloudRoomMeta;
  events: ScoreEvent[];
  cursor: number;
  version: number;
  more: boolean;
  unchanged?: boolean;
  memberId?: string;
}
function key(url: string, code: string) {
  return 'score_access_v2:' + url + ':' + code;
}
function access(cfg: MemfireConfig, code: string) {
  return readStorage<Access | null>(key(cfg.url, code), null);
}
function save(cfg: MemfireConfig, code: string, p: Page) {
  const { ticket, host, accessId, signal } = p;
  if (!ticket || !p.meta || !Array.isArray(p.events) || p.meta.roomCode !== code)
    throw new Error('服务返回数据不完整');
  writeStorage(key(cfg.url, code), { ticket, host, accessId, signal });
  if (access(cfg, code)?.ticket !== ticket) throw new Error('凭证保存失败，请检查本机存储空间');
  p.meta.management = { host, accessId, memberId: p.memberId, archived:p.archived, version:p.version };
}
// Keep the metadata envelope small. The server preserves any omitted existing avatars.
function compactMeta(
  meta: Pick<CloudRoomMeta, 'title' | 'initialScore' | 'players' | 'quickSteps' | 'hostClientId'>,
) {
  const { title, initialScore, players, quickSteps, hostClientId } = meta;
  let budget = 44000;
  return {
    title,
    initialScore,
    quickSteps,
    hostClientId,
    players: players.map(({ avatarUrl, ...p }) => {
      if (!avatarUrl || avatarUrl.length > budget) return p;
      budget -= avatarUrl.length;
      return { ...p, avatarUrl };
    }),
  };
}
export async function testMemfireConnection(rawUrl: string, rawAnonKey: string) {
  try {
    const res = await rpc<{ ok: boolean }>(
      { url: rawUrl.trim().replace(/\/+$/, ''), anonKey: rawAnonKey.trim() },
      'score',
      { action: 'ping' },
    );
    return { ok: res.ok, message: res.ok ? '计分服务已就绪' : '请检查数据库版本' };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export function createMemfireAdapter(): RoomSyncAdapter {
  // Keep one immutable copy in memory. Never resolve a cache hit against another room.
  let roster: { key: string; tag: string; players: CloudRoomMeta['players'] } | undefined;
  let manual: (() => Promise<void>) | undefined, activity: (() => void) | undefined;
  const joining = new Map<string, Promise<Page>>();
  let initial: { key: string; cursor: number; version: number; signal: string } | undefined;
  async function call(
    cfg: MemfireConfig,
    code: string,
    action: string,
    params: Record<string, unknown> = {},
  ) {
    const roomKey = key(cfg.url, code);
    const cached = action === 'sync' && roster?.key === roomKey ? roster : undefined;
    const p = await rpc<Page>(cfg, 'score', {
      action,
      code,
      ticket: access(cfg, code)?.ticket,
      ...(cached ? { playersTag: cached.tag } : {}),
      ...params,
    });
    if (action === 'leave') roster = undefined;
    if (!p.unchanged && action !== 'leave' && action !== 'push') {
      if (p.playersTag && p.meta) {
        if (Array.isArray(p.meta.players)) {
          roster = { key: roomKey, tag: p.playersTag, players: p.meta.players.map(player => ({ ...player })) };
        } else if (cached?.tag === p.playersTag) {
          p.meta.players = cached.players.map(player => ({ ...player }));
        } else {
          roster = undefined;
          throw new Error('计分名单已变化，请重新同步');
        }
      }
      save(cfg, code, p);
    }
    return p;
  }
  function join(cfg: MemfireConfig, code: string) {
    const k = key(cfg.url, code);
    const request = joining.get(k) || call(cfg, code, 'join').finally(() => joining.delete(k));
    joining.set(k, request);
    return request;
  }
  async function read(cfg: MemfireConfig, code: string, cursor = 0, version?: number) {
    let p: Page;
    if (!access(cfg, code)) p = await join(cfg, code);
    else p = await call(cfg, code, 'sync', { after: cursor, version });
    if (p.unchanged) return p;
    const firstVersion = p.version;
    const events = p.events.slice();
    while (p.more) {
      const prev = p.cursor;
      p = await call(cfg, code, 'sync', { after: prev });
      // A full 100-row page advertises "more" even when it ends exactly at the head.
      if (p.cursor < prev || (p.cursor === prev && (p.more || p.events.length)) ||
          (p.cursor > prev && !p.events.length)) throw new Error('分页游标异常');
      events.push(...p.events);
    }
    return { ...p, version: firstVersion, events };
  }
  async function pushEvents(code: string, events: ScoreEvent[]) {
    const cfg = getMemfireConfig();
    if (!access(cfg, code)) await join(cfg, code);
    // Conservative 3-byte estimate for each UTF-16 unit, leaving room for the envelope.
    let batch: ScoreEvent[] = [],
      size = 0;
    async function pushBatch() {
      const ack = await call(cfg, code, 'push', { events: batch });
      // Pre-upgrade functions only return ok after confirming the entire transaction.
      if (ack.ok !== true || (ack.acceptedIds !== undefined &&
          (!Array.isArray(ack.acceptedIds) || ack.acceptedIds.length !== batch.length ||
           batch.some((event, i) => ack.acceptedIds![i] !== event.id))))
        throw new Error('服务器未确认整批流水，将按原编号重试');
    }
    for (const e of events) {
      const length = JSON.stringify(e).length * 3;
      if (batch.length && (size + length > 56000 || batch.length === 50)) {
        await pushBatch();
        batch = [];
        size = 0;
      }
      batch.push(e);
      size += length;
    }
    if (batch.length) await pushBatch();
  }
  async function createRoom(session: ScoreSession) {
    const cfg = getMemfireConfig();
    const meta = compactMeta(session);
    const code = generateRoomCode();
    const p = await call(cfg, code, 'create', { meta });
    // The store queues the pre-existing events durably before trying to send them.
    return p.meta;
  }
  async function updateRoomMeta(code: string, meta: CloudRoomMeta) {
    const cfg = getMemfireConfig();
    const a = access(cfg, code) || (await join(cfg, code));
    if (a.host) await call(cfg, code, 'meta', { meta: compactMeta(meta) });
    else {
      const player = meta.players.find((p) => p.clientId === getOrCreateClientId() && p.active);
      if (!player) throw new Error('仅房主可管理房间');
      await call(cfg, code, 'profile', { player });
    }
  }
  function subscribe(code: string, h: RoomSubscribeHandlers) {
    const cfg = getMemfireConfig();
    const seed = initial?.key === key(cfg.url, code) ? initial : undefined;
    initial = undefined;
    let closed = false,
      live = false,
      failures = 0,
      cursor = seed?.cursor || 0,
      last = Date.now(),
      version = seed?.version;
    let timer: ReturnType<typeof setTimeout> | undefined, stop: (() => void) | undefined;
    let due = Infinity;
    let pending: Promise<void> | undefined,
      again = false;
    function schedule(ms: number) {
      if (closed || due <= Date.now() + ms) return;
      due = Date.now() + ms;
      clearTimeout(timer);
      timer = setTimeout(() => {
        due = Infinity;
        void pull().catch(() => {});
      }, ms);
    }
    function pull(rescan = false): Promise<void> {
      if (closed) return Promise.reject(new Error('房间连接已关闭'));
      if (pending) {
        // A manual audit must not return the result of an older in-flight poll.
        if (rescan) return pending.catch(() => {}).then(() => pull(true));
        again = true;
        return pending;
      }
      clearTimeout(timer);
      due = Infinity;
      const started = Date.now();
      pending = (async () => {
        try {
          const p = rescan ? await read(cfg, code) : await read(cfg, code, cursor, version);
          if (closed) return;
          failures = 0;
          if (!p.unchanged) {
            last = Date.now();
            const applied = h.onMetaUpdate(p.meta);
            if (p.events.length) h.onEvents(p.events);
            version = applied === false ? undefined : p.version;
            cursor = p.cursor;
          }
          const signal = p.signal || seed?.signal;
          if (!stop && signal)
            stop = subscribeSignal(
              cfg,
              { score: signal },
              () => {
                if (pending) again = true;
                else schedule(180);
              },
              (online) => {
                live = online;
                if (!online) schedule(3000);
                if (!closed) h.onStatusChange(online ? 'live' : 'polling');
              },
            );
          h.onStatusChange(live ? 'live' : 'polling');
        } catch (e) {
          if (!closed) {
            failures++;
            h.onStatusChange('offline');
            h.onError?.((e as Error).message);
          }
          throw e;
        } finally {
          pending = undefined;
          schedule(
            again && !failures
              ? 250
              : failures
                ? pollDelay(Date.now() - last, failures)
                : Math.max(250, (live ? 5000 : Math.min(5000, pollDelay(Date.now() - last))) -
                    (Date.now() - started)),
          );
          again = false;
        }
      })();
      return pending;
    }
    const audit = () => pull(true);
    manual = audit;
    activity = () => {
      last = Date.now();
      schedule(1200);
    };
    h.onStatusChange('connecting');
    schedule(0);
    return () => {
      closed = true;
      clearTimeout(timer);
      stop?.();
      if (manual === audit) {
        manual = undefined;
        activity = undefined;
      }
    };
  }
  return {
    name: 'memfire-cloud',
    createRoom,
    updateRoomMeta,
    pushEvents,
    subscribe,
    isConfigured: () => Boolean(getMemfireConfig().url && getMemfireConfig().anonKey),
    async fetchRoom(raw) {
      const cfg = getMemfireConfig(),
        code = normalizeRoomCode(raw);
      const p = await read(cfg, code);
      initial = { key: key(cfg.url, code), cursor: p.cursor, version: p.version, signal: p.signal };
      return { meta: p.meta, events: p.events };
    },
    async leaveRoom(code) {
      const cfg = getMemfireConfig();
      await call(cfg, code, 'leave');
      removeStorage(key(cfg.url, code));
    },
    async setArchived(code, archived, version) {
      const p = await call(getMemfireConfig(), code, archived ? 'archive' : 'reopen', { version });
      return p.meta;
    },
    notifyLocalActivity: () => activity?.(),
    async triggerManualSync() {
      if (!manual) throw new Error('请先打开房间');
      await manual();
    },
  };
}
