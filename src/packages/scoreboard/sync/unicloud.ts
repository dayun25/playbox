/**
 * uniCloud 支付宝云（免费版）省额度实时同步适配器
 *
 * 省额度核心策略（适配免费版 1.5 万次/月）：
 * 1. 写入防抖合并：连续快点 +1/+1/+1（300ms 窗口内）合并成 1 次云函数调用
 * 2. 写入顺带拉取：push_events / update_meta 同一次请求里带回别人新记的分，一石二鸟
 * 3. 增量拉取：携带 sinceTs / sinceMetaTs，只回传增量事件和变更过的元信息
 * 4. 智能变频轮询：活跃期按基线间隔（默认 12s），超过 60s 无新记分自动降频至 24s，超过 3 分钟降频至 45s；
 *    也可设为 0（纯按需同步：记分/切回页面/点刷新才请求）
 */

import { generateRoomCode, normalizeRoomCode } from '@/shared/utils/id';
import { getCloudSyncConfig } from '@/shared/utils/cloudConfig';
import { recordFault } from '@/shared/utils/diagnostics';
import type { ScoreEvent, ScoreSession } from '../types';
import type {
  CloudRoomMeta,
  RoomSubscribeHandlers,
  RoomSyncAdapter,
  RoomSyncPullResult
} from './types';

interface UniCloudResponse {
  ok: boolean;
  message?: string;
  meta?: CloudRoomMeta | null;
  metaUpdatedAt?: number;
  events?: ScoreEvent[];
  service?: string;
}

function postUniCloud(
  endpoint: string,
  token: string,
  payload: Record<string, unknown>
): Promise<UniCloudResponse> {
  return new Promise((resolve, reject) => {
    if (!/^https:\/\//i.test(endpoint)) return reject(new Error('云函数地址必须使用 HTTPS'));
    const header: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (token) {
      header['x-playbox-token'] = token;
    }

    uni.request({
      url: endpoint,
      method: 'POST',
      header,
      data: payload,
      timeout: 10000,
      success(res) {
        const data = (typeof res.data === 'string'
          ? (() => {
              try {
                return JSON.parse(res.data) as UniCloudResponse;
              } catch {
                return { ok: false, message: `云端返回非 JSON（HTTP ${res.statusCode}）` };
              }
            })()
          : (res.data as UniCloudResponse)) || { ok: false };

        if (res.statusCode >= 200 && res.statusCode < 300 && data.ok !== false) {
          resolve(data);
        } else {
          recordFault('unicloud', res.statusCode === 429 ? 'limited' : 'server');
          reject(new Error(data.message || `云端请求失败（HTTP ${res.statusCode}）`));
        }
      },
      fail() {
        recordFault('unicloud', 'network');
        reject(new Error('网络请求失败，请检查合法域名或网络'));
      }
    });
  });
}

export async function testUniCloudEndpoint(
  endpoint: string,
  token = ''
): Promise<{ ok: boolean; message: string }> {
  const cleanUrl = endpoint.trim().replace(/\/+$/, '');
  if (!cleanUrl) {
    return { ok: false, message: '请先填写支付宝云云函数 URL' };
  }
  try {
    const res = await postUniCloud(cleanUrl, token.trim(), { action: 'ping' });
    if (res.ok) {
      return { ok: true, message: '连接成功！支付宝云同步服务已就绪' };
    }
    return { ok: false, message: res.message || '连接返回异常' };
  } catch (err: unknown) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '连接失败'
    };
  }
}

export function computeAdaptivePollDelayMs(baseSec: number, idleMs: number): number {
  if (baseSec <= 0) return 0;
  const baseMs = baseSec * 1000;
  if (idleMs >= 180_000) {
    return Math.max(45_000, Math.round(baseMs * 3.5));
  }
  if (idleMs >= 60_000) {
    return Math.max(24_000, baseMs * 2);
  }
  return baseMs;
}

export function createUniCloudAdapter(): RoomSyncAdapter {
  let activeNotifyLocalActivity: (() => void) | null = null;
  let activeManualSync: (() => Promise<void>) | null = null;
  let activeApplyResponse: ((res: UniCloudResponse) => void) | null = null;
  let activeGetCursors: (() => { sinceTs: number; sinceMetaTs: number }) | null = null;

  // 写入防抖合并缓冲区（按房间聚合，300ms 内连续点分合并成 1 次云函数调用）
  const pendingByRoom = new Map<
    string,
    {
      events: ScoreEvent[];
      timer: ReturnType<typeof setTimeout> | null;
      waiters: Array<{
        resolve: (val: RoomSyncPullResult | void) => void;
        reject: (err: Error) => void;
      }>;
    }
  >();

  function requireConfig() {
    const cfg = getCloudSyncConfig();
    if (!cfg.unicloudEndpoint) {
      throw new Error('尚未配置支付宝云云函数 URL');
    }
    return cfg;
  }

  async function flushRoomEvents(roomCode: string): Promise<void> {
    const bucket = pendingByRoom.get(roomCode);
    if (!bucket) return;
    pendingByRoom.delete(roomCode);

    const eventsToSend = bucket.events;
    const waiters = bucket.waiters;
    if (eventsToSend.length === 0) {
      waiters.forEach((w) => w.resolve(undefined));
      return;
    }

    try {
      const cfg = requireConfig();
      const cursors = activeGetCursors ? activeGetCursors() : { sinceTs: 0, sinceMetaTs: 0 };
      const res = await postUniCloud(cfg.unicloudEndpoint, cfg.unicloudToken, {
        action: 'push_events',
        roomCode,
        events: eventsToSend,
        sinceTs: cursors.sinceTs,
        sinceMetaTs: cursors.sinceMetaTs
      });

      if (activeApplyResponse) {
        activeApplyResponse(res);
      }
      activeNotifyLocalActivity?.();

      const pullResult: RoomSyncPullResult = {
        meta: res.meta || undefined,
        events: Array.isArray(res.events) ? res.events : []
      };
      waiters.forEach((w) => w.resolve(pullResult));
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error('同步事件失败');
      waiters.forEach((w) => w.reject(error));
    }
  }

  async function createRoom(session: ScoreSession): Promise<CloudRoomMeta> {
    const cfg = requireConfig();
    const roomCode = session.roomCode ? normalizeRoomCode(session.roomCode) : generateRoomCode(6);
    const meta: CloudRoomMeta = {
      roomCode,
      title: session.title,
      initialScore: session.initialScore,
      quickSteps: session.quickSteps,
      players: session.players,
      hostClientId: session.hostClientId,
      updatedAt: Date.now()
    };

    const res = await postUniCloud(cfg.unicloudEndpoint, cfg.unicloudToken, {
      action: 'create_room',
      roomCode,
      meta,
      events: session.events
    });

    return res.meta || meta;
  }

  async function fetchRoom(
    rawCode: string,
    options?: { sinceTs?: number; sinceMetaTs?: number }
  ): Promise<{ meta: CloudRoomMeta; events: ScoreEvent[] } | null> {
    const cfg = requireConfig();
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;

    try {
      const res = await postUniCloud(cfg.unicloudEndpoint, cfg.unicloudToken, {
        action: 'pull',
        roomCode: code,
        sinceTs: options?.sinceTs || 0,
        sinceMetaTs: options?.sinceMetaTs || 0
      });

      if (!res.meta && !options?.sinceMetaTs) {
        return null;
      }

      return {
        meta: res.meta as CloudRoomMeta,
        events: Array.isArray(res.events) ? res.events : []
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('未找到房间') || msg.includes('404')) {
        return null;
      }
      throw err;
    }
  }

  function pushEvents(
    rawCode: string,
    events: ScoreEvent[]
  ): Promise<RoomSyncPullResult | void> {
    if (events.length === 0) return Promise.resolve();
    const code = normalizeRoomCode(rawCode);
    if (!code) return Promise.resolve();

    return new Promise((resolve, reject) => {
      let bucket = pendingByRoom.get(code);
      if (!bucket) {
        bucket = { events: [], timer: null, waiters: [] };
        pendingByRoom.set(code, bucket);
      }

      // 合并去重
      const existingIds = new Set(bucket.events.map((e) => e.id));
      for (const ev of events) {
        if (!existingIds.has(ev.id)) {
          bucket.events.push(ev);
          existingIds.add(ev.id);
        }
      }
      bucket.waiters.push({ resolve, reject });

      if (bucket.timer) {
        clearTimeout(bucket.timer);
      }
      // 300ms 防抖合包：连点 5 次 +1 只消耗 1 次云函数调用
      bucket.timer = setTimeout(() => {
        void flushRoomEvents(code);
      }, 300);
    });
  }

  async function updateRoomMeta(
    rawCode: string,
    meta: CloudRoomMeta,
    options?: { sinceTs?: number }
  ): Promise<RoomSyncPullResult | void> {
    const cfg = requireConfig();
    const code = normalizeRoomCode(rawCode);
    const cursors = activeGetCursors ? activeGetCursors() : { sinceTs: 0, sinceMetaTs: 0 };

    const res = await postUniCloud(cfg.unicloudEndpoint, cfg.unicloudToken, {
      action: 'update_meta',
      roomCode: code,
      meta,
      sinceTs: options?.sinceTs ?? cursors.sinceTs
    });

    if (activeApplyResponse) {
      activeApplyResponse(res);
    }
    activeNotifyLocalActivity?.();

    return {
      meta: res.meta || undefined,
      events: Array.isArray(res.events) ? res.events : []
    };
  }

  function subscribe(rawCode: string, handlers: RoomSubscribeHandlers): () => void {
    const cfg = getCloudSyncConfig();
    const code = normalizeRoomCode(rawCode);
    if (!cfg.unicloudEndpoint || !code) {
      handlers.onStatusChange('local');
      return () => {};
    }

    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let lastEventTs = 0;
    let lastMetaUpdatedAt = 0;
    let lastActivityAt = Date.now();
    const seenEventIds = new Set<string>();

    function clearPollTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function applyResponse(res: UniCloudResponse) {
      if (closed) return;
      let hasNewData = false;

      if (res.meta) {
        if (res.meta.updatedAt > lastMetaUpdatedAt) {
          lastMetaUpdatedAt = res.meta.updatedAt;
          hasNewData = true;
        }
        handlers.onMetaUpdate(res.meta);
      } else if (res.metaUpdatedAt && res.metaUpdatedAt > lastMetaUpdatedAt) {
        lastMetaUpdatedAt = res.metaUpdatedAt;
      }

      if (Array.isArray(res.events) && res.events.length > 0) {
        const fresh: ScoreEvent[] = [];
        for (const ev of res.events) {
          if (!ev || !ev.id) continue;
          if (ev.createdAt > lastEventTs) {
            lastEventTs = ev.createdAt;
          }
          if (!seenEventIds.has(ev.id)) {
            seenEventIds.add(ev.id);
            fresh.push(ev);
          }
        }
        if (fresh.length > 0) {
          hasNewData = true;
          handlers.onEvents(fresh);
        }
      }

      if (hasNewData) {
        lastActivityAt = Date.now();
      }
      handlers.onStatusChange('polling');
    }

    function scheduleNextPoll() {
      if (closed) return;
      clearPollTimer();
      const latestCfg = getCloudSyncConfig();
      const delayMs = computeAdaptivePollDelayMs(
        latestCfg.pollIntervalSec,
        Date.now() - lastActivityAt
      );
      if (delayMs <= 0) {
        // 纯按需省额度模式：不设后台轮询定时器
        return;
      }
      timer = setTimeout(() => {
        void pullOnce(false);
      }, delayMs);
    }

    async function pullOnce(forceFullMeta: boolean) {
      if (closed || inFlight) return;
      inFlight = true;
      try {
        const latestCfg = getCloudSyncConfig();
        if (!latestCfg.unicloudEndpoint) {
          handlers.onStatusChange('local');
          return;
        }
        const res = await postUniCloud(latestCfg.unicloudEndpoint, latestCfg.unicloudToken, {
          action: 'pull',
          roomCode: code,
          sinceTs: lastEventTs,
          sinceMetaTs: forceFullMeta ? 0 : lastMetaUpdatedAt
        });
        applyResponse(res);
      } catch {
        if (!closed) {
          handlers.onStatusChange('offline');
        }
      } finally {
        inFlight = false;
        scheduleNextPoll();
      }
    }

    activeGetCursors = () => ({ sinceTs: lastEventTs, sinceMetaTs: lastMetaUpdatedAt });
    activeApplyResponse = applyResponse;
    activeNotifyLocalActivity = () => {
      if (closed) return;
      lastActivityAt = Date.now();
      scheduleNextPoll();
    };
    activeManualSync = async () => {
      lastActivityAt = Date.now();
      clearPollTimer();
      await pullOnce(true);
    };

    handlers.onStatusChange('connecting');
    // 进房先立刻拉一次，追平最新状态
    void pullOnce(true);

    return () => {
      closed = true;
      clearPollTimer();
      activeNotifyLocalActivity = null;
      activeManualSync = null;
      activeApplyResponse = null;
      activeGetCursors = null;
    };
  }

  return {
    name: 'unicloud-alipay',
    isConfigured: () => Boolean(getCloudSyncConfig().unicloudEndpoint),
    createRoom,
    fetchRoom,
    pushEvents,
    updateRoomMeta,
    subscribe,
    notifyLocalActivity: () => {
      activeNotifyLocalActivity?.();
    },
    triggerManualSync: async () => {
      if (activeManualSync) {
        await activeManualSync();
      }
    }
  };
}
