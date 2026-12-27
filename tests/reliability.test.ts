import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getScoreSyncAdapter,
  setScoreSyncAdapter,
  useScoreboardStore,
} from '@/packages/scoreboard/store';
import { scorebooksKey } from '@/packages/scoreboard/scorebooks';
import type { ScoreEvent } from '@/packages/scoreboard/types';
import type { RoomSubscribeHandlers, RoomSyncAdapter } from '@/packages/scoreboard/sync/types';
import { createMemfireAdapter } from '@/packages/scoreboard/sync/memfire';
import { saveMemfireConfigOverride } from '@/shared/utils/memfireConfig';
import { isOlderSnapshot, mergeRoomUpdate, type Room } from '@/packages/party/room';

const original = getScoreSyncAdapter();
let disk: Map<string, string>;
let handlers: RoomSubscribeHandlers;
const reload = () => {
  setActivePinia(createPinia());
  return useScoreboardStore();
};
async function create(overrides: Partial<RoomSyncAdapter>) {
  setScoreSyncAdapter({
    name: 'memfire-cloud',
    isConfigured: () => true,
    createRoom: async (s) => ({ ...s, roomCode: 'SCORE1', management: { host: true, accessId: 'host' } }),
    fetchRoom: async () => null,
    pushEvents: async () => {},
    updateRoomMeta: async () => {},
    subscribe: (_code, h) => {
      handlers = h;
      return () => {};
    },
    ...overrides,
  });
  const store = reload();
  store.startNewSession({ playerCount: 2, title: '可靠性测试' });
  await store.enableCloudRoom();
  return store;
}
beforeEach(() => {
  vi.useFakeTimers();
  disk = new Map();
  vi.stubGlobal('uni', {
    setStorageSync: (k: string, v: unknown) => disk.set(k, JSON.stringify(v)),
    getStorageSync: (k: string) => (disk.has(k) ? JSON.parse(disk.get(k)!) : ''),
    getStorageInfoSync: () => ({ keys: [...disk.keys()] }),
    removeStorageSync: (k: string) => disk.delete(k),
    showToast: vi.fn(),
  });
});
afterEach(() => {
  useScoreboardStore().disconnectLiveSync();
  setScoreSyncAdapter(original);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('记分故障恢复', () => {
  it('存储逆序返回撤销和原流水时，仍先提交原流水', async () => {
    const sent: string[] = [];
    let offline = true;
    const store = await create({
      pushEvents: async (_, events) => {
        if (offline) throw Error('offline');
        sent.push(...events.map((e) => e.type));
      },
    });
    const saved = disk.get(scorebooksKey)!;
    store.addDelta(store.activeSession!.players[0].id, 10);
    store.undoEvent(store.activeSession!.events[0].id);
    await store.flushPendingOutbox();
    store.disconnectLiveSync();
    disk.set(scorebooksKey, saved);
    disk = new Map([...disk.entries()].reverse());
    const next = reload();
    offline = false;
    await next.flushPendingOutbox();
    expect(sent).toEqual(['delta', 'undo']);
    expect(next.activeSession?.pendingEventIds).toBeUndefined();
  });
  it('快速连点、断网、丢回包、重开和同时补发均按原流水号收敛', async () => {
    const server = new Map<string, ScoreEvent>();
    const calls: string[][] = [];
    let parallel = 0,
      peak = 0;
    const store = await create({
      pushEvents: async (_code, events) => {
        const attempt = calls.push(events.map((e) => e.id));
        peak = Math.max(peak, ++parallel);
        try {
          await Promise.resolve();
          if (attempt === 1) throw Error('离线');
          for (const e of events) {
            if (server.has(e.id)) expect(server.get(e.id)).toEqual(e);
            server.set(e.id, e);
          }
          if (attempt === 2) throw Error('提交成功但回包丢失');
        } finally {
          parallel--;
        }
      },
    });
    const [a, b] = store.activeSession!.players;
    for (let i = 0; i < 120; i++) store.giveScore(a.id, b.id, 1);
    expect(store.activeBoard!.scoreMap[b.id]).toBe(120);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(121);
    expect(store.activeSession?.pendingEventIds).toHaveLength(120);
    await store.flushPendingOutbox();
    expect(server.size).toBe(50);
    expect(store.activeSession?.pendingEventIds).toHaveLength(120);
    store.disconnectLiveSync();
    const next = reload();
    next.connectLiveSync();
    await Promise.all(Array.from({ length: 20 }, () => next.flushPendingOutbox()));
    expect(peak).toBe(1);
    expect(calls.map((c) => c.length)).toEqual([50, 50, 50, 50, 20]);
    expect(calls[0]).toEqual(calls[2]);
    expect(server.size).toBe(120);
    handlers.onEvents([...server.values()].reverse());
    expect(next.activeSession?.pendingEventIds).toBeUndefined();
    expect(next.activeSession?.events).toHaveLength(120);
    expect(next.activeBoard!.scoreMap).toEqual({ [a.id]: -120, [b.id]: 120 });
    expect([...disk.keys()].some((k) => k.includes(':unsent:'))).toBe(false);
  });
  it('旧标签页覆盖账本后可从单笔日志恢复，编号相同但分值不同不能确认', async () => {
    const store = await create({
      pushEvents: async () => {
        throw Error('offline');
      },
    });
    const saved = disk.get(scorebooksKey)!;
    const id = store.activeSession!.players[0].id;
    store.addDelta(id, 9);
    const event = store.activeSession!.events[0];
    await store.flushPendingOutbox();
    store.disconnectLiveSync();
    disk.set(scorebooksKey, saved);
    const next = reload();
    expect(next.activeSession?.pendingEventIds).toEqual([event.id]);
    expect(next.activeBoard!.scoreMap[id]).toBe(9);
    next.connectLiveSync();
    handlers.onEvents([{ ...event, amount: 42 } as ScoreEvent]);
    expect(next.activeSession?.conflicts?.length).toBe(1);
    expect(next.activeSession?.pendingEventIds).toEqual([event.id]);
    expect(next.activeBoard!.scoreMap[id]).toBe(9);
    await expect(next.exitCurrentRoom()).rejects.toThrow('未保存或未同步');
    handlers.onEvents([{ ...event, id: 'other', amount: 2 } as ScoreEvent]);
    expect(next.activeBoard!.scoreMap[id]).toBe(11);
    next.undoEvent(event.id);
    next.acceptServerEvent(event.id);
    expect(next.activeBoard!.scoreMap[id]).toBe(44);
    expect(next.activeSession?.conflicts?.[0].localUndo).toHaveLength(1);
    expect(next.activeSession?.conflicts?.[0].local).toEqual(event);
    expect(next.activeSession?.pendingEventIds).toBeUndefined();
  });
  it('首批回包途中新增记分、撤销和重置，原顺序与新队列均保留', async () => {
    let release!: () => void;
    const wait = new Promise<void>((ok) => {
      release = ok;
    });
    const calls: ScoreEvent[][] = [];
    const store = await create({
      pushEvents: async (_, events) => {
        calls.push(events);
        await wait;
      },
    });
    const id = store.activeSession!.players[0].id;
    store.addDelta(id, 5);
    const ack = store.flushPendingOutbox();
    store.undoEvent(store.activeSession!.events[0].id);
    store.resetRound();
    store.addDelta(id, 12);
    release();
    await ack;
    expect(calls.flat().map((e) => e.type)).toEqual(['delta', 'undo', 'reset', 'delta']);
    expect(store.activeBoard!.scoreMap[id]).toBe(12);
    expect(store.activeSession?.pendingEventIds).toBeUndefined();
  });
  it('改名期间修改第二次，早期回包不能清掉后续修改', async () => {
    let release!: () => void;
    const wait = new Promise<void>((ok) => {
      release = ok;
    });
    const names: string[] = [];
    const store = await create({
      updateRoomMeta: async (_, meta) => {
        if (!names.length) await wait;
        names.push(meta.players[0].name);
      },
    });
    const id = store.activeSession!.players[0].id;
    store.renamePlayer(id, '甲');
    store.renamePlayer(id, '乙');
    release();
    await store.flushPendingOutbox();
    expect(names).toEqual(['甲', '乙']);
    expect(store.activeSession?.metaDirty).toBeUndefined();
  });
  it('HTTP 成功但回执缺少流水号时拒绝确认整批', async () => {
    setActivePinia(createPinia());
    saveMemfireConfigOverride({ url: 'https://local.invalid', anonKey: 'sb_publishable_test' });
    uni.request = vi.fn((o: any) =>
      o.success({
        statusCode: 200,
        data:
          o.data.req.action === 'join'
            ? { ticket: 'test', meta: { roomCode: 'SCORE1' }, events: [] }
            : { ok: true, acceptedIds: [] },
      }),
    ) as any;
    await expect(
      createMemfireAdapter().pushEvents('SCORE1', [
        { type: 'reset', createdAt: 1, id: 'ev', actor: '甲' },
      ]),
    ).rejects.toThrow('未确认');
  });
  it('分页丢失后从旧游标补齐，手动核对从头重放，旧订阅不能回写', async () => {
    setActivePinia(createPinia());
    saveMemfireConfigOverride({ url: 'https://local.invalid', anonKey: 'sb_publishable_test' });
    const page = { ticket: 't', meta: { roomCode: 'SCORE1' }, events: [], cursor: 0, version: 1 };
    const cursors: number[] = [];
    let lost = true;
    uni.request = vi.fn((o: any) => {
      const q = o.data.req;
      if (q.action === 'join') return o.success({ statusCode: 200, data: page });
      cursors.push(q.after);
      if (q.after === 1 && lost) {
        lost = false;
        return o.fail();
      }
      o.success({
        statusCode: 200,
        data: {
          ...page,
          version: 2,
          cursor: q.after + 1,
          more: q.after === 0,
          events: [{ id: 'e' + q.after }],
        },
      });
    }) as any;
    const adapter = createMemfireAdapter();
    const onEvents = vi.fn();
    const stop = adapter.subscribe('SCORE1', {
      onEvents,
      onMetaUpdate: vi.fn(),
      onStatusChange: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(3300);
    expect(onEvents).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(6100);
    expect(cursors).toEqual([0, 1, 0, 1]);
    expect(onEvents).toHaveBeenLastCalledWith([{ id: 'e0' }, { id: 'e1' }]);
    await adapter.triggerManualSync!();
    expect(cursors.slice(-2)).toEqual([0, 1]);
    stop();
    const store = await create({});
    const old = handlers;
    store.disconnectLiveSync();
    store.connectLiveSync();
    old.onStatusChange('offline');
    old.onEvents([{ id: 'old', type: 'reset', createdAt: 1, actor: '甲' }]);
    expect(store.activeSession!.events).toHaveLength(0);
    expect(store.syncState).not.toBe('offline');
  });
  it('卧底旧版号和不连续的历史不能覆盖本地，增量只合并一次', () => {
    setActivePinia(createPinia());
    const room = {
      code: '123456',
      me: 'a',
      ticket: 'x',
      turn: 2,
      revision: 12,
      rosterTag: 'r',
      voteHistory: [{ outcome: '平票', winner: null, tally: [] }],
      players: [],
    } as unknown as Room;
    expect(isOlderSnapshot(room, { ...room, revision: 11 })).toBe(true);
    const next = mergeRoomUpdate(room, { ...room, historyBase: 1, turn: 3 });
    expect(next.voteHistory).toHaveLength(2);
    expect(() => mergeRoomUpdate(next, { ...room, historyBase: 1, turn: 4 })).toThrow('不连续');
  });
});
