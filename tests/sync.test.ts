import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  getCloudSyncConfig,
  isCloudSyncConfigured,
  saveCloudSyncConfig
} from '@/shared/utils/cloudConfig';
import { clearMemoryStorage, writeStorage } from '@/shared/utils/storage';
import { useAppStore } from '@/shared/stores/app';
import { NICKNAME_LIMIT } from '@/shared/utils/nickname';
import {
  computeAdaptivePollDelayMs,
  createUniCloudAdapter,
  testUniCloudEndpoint
} from '@/packages/scoreboard/sync/unicloud';
import {
  createWxCloudAdapter,
  testWxCloudConnection
} from '@/packages/scoreboard/sync/wxcloud';
import { createCloudRouterAdapter } from '@/packages/scoreboard/sync/cloudRouter';
import {
  chunkArray,
  createLanUdpAdapter,
  decodeUdpMessage,
  LAN_UDP_PORT,
  startLanRoomDiscovery
} from '@/packages/scoreboard/sync/lanUdp';
import {
  sortedSessions,
  resolveCurrentPlayerId,
  setLanSyncAdapter,
  setScoreSyncAdapter,
  useScoreboardStore
} from '@/packages/scoreboard/store';
import { mergePlayers } from '@/packages/scoreboard/engine';
import { createMemfireAdapter } from '@/packages/scoreboard/sync/memfire';
import { getOrCreateClientId } from '@/shared/utils/id';
import { detectBrowserLabel, getBrandShortcutGuide } from '@/shared/utils/pwaGuide';
import {
  generateRandomWebProfile,
  NICKNAME_ADJECTIVES,
  NICKNAME_NOUNS,
  STANDALONE_NICKNAMES,
  PRESET_AVATARS,
  randomPresetAvatarUri,
  randomPresetNickname
} from '@/shared/utils/avatars';
import type { ScoreEvent } from '@/packages/scoreboard/types';
import type { CloudRoomMeta, RoomSyncAdapter } from '@/packages/scoreboard/sync/types';

function encodeUtf8ToArrayBuffer(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer;
}

describe('跨网配置与省额度支付宝云同步', () => {
  beforeEach(() => {
    clearMemoryStorage();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('正确读写支付宝云与 MemFire 配置并裁剪轮询间隔', () => {
    expect(isCloudSyncConfigured()).toBe(false);

    saveCloudSyncConfig({
      provider: 'unicloud',
      unicloudEndpoint: 'https://demo.api-hz.cloudbasefunction.cn/score-sync/',
      unicloudToken: 'secret123',
      pollIntervalSec: 12
    });

    const cfg = getCloudSyncConfig();
    expect(cfg.provider).toBe('unicloud');
    expect(cfg.unicloudEndpoint).toBe('https://demo.api-hz.cloudbasefunction.cn/score-sync');
    expect(cfg.unicloudToken).toBe('secret123');
    expect(cfg.pollIntervalSec).toBe(12);
    expect(isCloudSyncConfigured(cfg)).toBe(true);

    // 0 表示纯手动模式
    saveCloudSyncConfig({ pollIntervalSec: 0 });
    expect(getCloudSyncConfig().pollIntervalSec).toBe(0);
  });

  it('智能变频轮询随闲置时间自动降频，设为 0 时关闭后台轮询', () => {
    expect(computeAdaptivePollDelayMs(0, 0)).toBe(0);
    expect(computeAdaptivePollDelayMs(12, 10_000)).toBe(12_000);
    expect(computeAdaptivePollDelayMs(12, 70_000)).toBe(24_000);
    expect(computeAdaptivePollDelayMs(12, 200_000)).toBe(45_000);
  });

  it('300ms 内连续多次记分合并为 1 次云函数调用，并在同一次响应里带回远端新分', async () => {
    saveCloudSyncConfig({
      provider: 'unicloud',
      unicloudEndpoint: 'https://demo.api-hz.cloudbasefunction.cn/score-sync',
      unicloudToken: 'tk1',
      pollIntervalSec: 0
    });

    const requests: Array<{ url: string; header: Record<string, string>; data: Record<string, unknown> }> = [];
    const remoteEv: ScoreEvent = {
      id: 'ev_remote_1',
      type: 'delta',
      playerId: 'p2',
      amount: 5,
      actor: '好友',
      createdAt: 5000
    };

    (globalThis as unknown as { uni: unknown }).uni = {
      request: (opts: {
        url: string;
        header: Record<string, string>;
        data: Record<string, unknown>;
        success: (res: { statusCode: number; data: unknown }) => void;
      }) => {
        requests.push({ url: opts.url, header: opts.header, data: opts.data });
        if (opts.data.action === 'ping') {
          opts.success({ statusCode: 200, data: { ok: true, service: 'playbox-score-sync' } });
          return;
        }
        opts.success({
          statusCode: 200,
          data: {
            ok: true,
            events: [remoteEv],
            meta: null,
            metaUpdatedAt: 1000
          }
        });
      }
    };

    const pingRes = await testUniCloudEndpoint(
      'https://demo.api-hz.cloudbasefunction.cn/score-sync',
      'tk1'
    );
    expect(pingRes.ok).toBe(true);
    expect(requests[0].header['x-playbox-token']).toBe('tk1');

    const adapter = createUniCloudAdapter();
    const receivedEvents: ScoreEvent[] = [];
    const unsub = adapter.subscribe('ABC123', {
      onEvents: (evs) => receivedEvents.push(...evs),
      onMetaUpdate: () => {},
      onStatusChange: () => {}
    });

    // 进房先有 1 次 pull
    const beforePushCount = requests.length;

    const e1: ScoreEvent = { id: 'e1', type: 'delta', playerId: 'p1', amount: 1, actor: '我', createdAt: 1000 };
    const e2: ScoreEvent = { id: 'e2', type: 'delta', playerId: 'p1', amount: 1, actor: '我', createdAt: 1100 };
    const e3: ScoreEvent = { id: 'e3', type: 'delta', playerId: 'p1', amount: 1, actor: '我', createdAt: 1200 };

    const p1 = adapter.pushEvents('ABC123', [e1]);
    const p2 = adapter.pushEvents('ABC123', [e2]);
    const p3 = adapter.pushEvents('ABC123', [e3]);

    // 触发 300ms 合包防抖
    await vi.advanceTimersByTimeAsync(350);
    await Promise.all([p1, p2, p3]);

    // 3 次连点只产生了 1 次 push_events 请求
    expect(requests.length - beforePushCount).toBe(1);
    const pushReq = requests[requests.length - 1];
    expect(pushReq.data.action).toBe('push_events');
    expect((pushReq.data.events as ScoreEvent[]).map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
    // 写入响应同时带回了好友的新事件
    expect(receivedEvents.some((e) => e.id === 'ev_remote_1')).toBe(true);

    unsub();
  });

  it('微信云开发适配器支持建房、300ms 原子 push 合包、watch 实时推送与路由切换', async () => {
    saveCloudSyncConfig({
      provider: 'wxcloud',
      wxcloudEnvId: 'cloud1-test-env'
    });

    const docs = new Map<string, Record<string, unknown>>();
    let watchOnChange: ((snap: { type?: string; docs?: Record<string, unknown>[] }) => void) | null = null;
    let pushCallCount = 0;

    (globalThis as unknown as { wx: unknown }).wx = {
      cloud: {
        init() {},
        database() {
          return {
            command: {
              push: (vals: unknown) => ({ __push: vals })
            },
            collection() {
              return {
                limit() {
                  return {
                    get: async () => ({ data: Array.from(docs.values()).slice(0, 1) })
                  };
                },
                where(cond: { _id: string }) {
                  return {
                    limit() {
                      return {
                        get: async () => {
                          const found = docs.get(cond._id);
                          return { data: found ? [found] : [] };
                        }
                      };
                    },
                    watch(opts: {
                      onChange: (snap: { type?: string; docs?: Record<string, unknown>[] }) => void;
                      onError: (err: unknown) => void;
                    }) {
                      watchOnChange = opts.onChange;
                      const found = docs.get(cond._id);
                      opts.onChange({ type: 'init', docs: found ? [found] : [] });
                      return { close: () => {} };
                    }
                  };
                },
                add: async ({ data }: { data: Record<string, unknown> }) => {
                  docs.set(String(data._id), { ...data });
                },
                doc(id: string) {
                  return {
                    update: async ({ data }: { data: Record<string, unknown> }) => {
                      const cur = docs.get(id) || { _id: id, events: [] };
                      const next = { ...cur };
                      for (const [k, v] of Object.entries(data)) {
                        if (v && typeof v === 'object' && '__push' in v) {
                          pushCallCount++;
                          const prevArr = Array.isArray(cur[k]) ? (cur[k] as unknown[]) : [];
                          const incoming = (v as { __push: unknown[] }).__push;
                          next[k] = prevArr.concat(incoming);
                        } else {
                          next[k] = v;
                        }
                      }
                      docs.set(id, next);
                      watchOnChange?.({ type: 'update', docs: [next] });
                    }
                  };
                }
              };
            }
          };
        }
      }
    };

    const ping = await testWxCloudConnection('cloud1-test-env');
    expect(ping.ok).toBe(true);

    const router = createCloudRouterAdapter();
    expect(router.name).toBe('wxcloud');
    expect(router.isConfigured()).toBe(true);

    const wxAdapter = createWxCloudAdapter();
    const meta = await wxAdapter.createRoom({
      id: 'sb_1',
      roomCode: 'WX1234',
      title: '微信云牌局',
      initialScore: 0,
      quickSteps: [1, 5, 10],
      players: [{ id: 'p1', name: '阿明', color: '#FFD233', active: true }],
      events: [],
      syncMode: 'cloud',
      hostClientId: 'dev_1',
      createdAt: 1000,
      updatedAt: 1000
    });
    expect(meta.roomCode).toBe('WX1234');

    const states: string[] = [];
    const watchedEvents: ScoreEvent[] = [];
    const unsub = wxAdapter.subscribe('WX1234', {
      onEvents: (evs) => watchedEvents.push(...evs),
      onMetaUpdate: () => {},
      onStatusChange: (s) => states.push(s)
    });
    expect(states[states.length - 1]).toBe('live');

    const p1 = wxAdapter.pushEvents('WX1234', [
      { id: 'wx_e1', type: 'delta', playerId: 'p1', amount: 1, actor: '阿明', createdAt: 2000 }
    ]);
    const p2 = wxAdapter.pushEvents('WX1234', [
      { id: 'wx_e2', type: 'delta', playerId: 'p1', amount: 5, actor: '阿明', createdAt: 2100 }
    ]);
    await vi.advanceTimersByTimeAsync(350);
    await Promise.all([p1, p2]);

    // 两次连点合并成 1 次原子 push，且通过 watch 实时回推
    expect(pushCallCount).toBe(1);
    expect(watchedEvents.map((e) => e.id)).toEqual(['wx_e1', 'wx_e2']);

    unsub();
    delete (globalThis as unknown as { wx?: unknown }).wx;
  });
});

describe('局域网 UDP 实时同步与双模 Store 编排', () => {
  beforeEach(() => {
    clearMemoryStorage();
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as unknown as { wx?: unknown }).wx;
  });

  it('纯 JS UTF-8 解码正确还原中文和 Emoji，切片工具正确分包', () => {
    const sample = JSON.stringify({ title: '周五麻将局🀄', players: ['张三', '李四'] });
    const decoded = decodeUdpMessage(encodeUtf8ToArrayBuffer(sample));
    expect(decoded).toBe(sample);

    const chunks = chunkArray([1, 2, 3, 4, 5], 2);
    expect(chunks).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('模拟局域网 UDP 房间广播发现、事件实时同步与好友计数', () => {
    type Listener = (res: { message: ArrayBuffer | string; remoteInfo: { address: string; port: number } }) => void;
    const sockets: Array<{
      id: number;
      port: number;
      listeners: Listener[];
      closed: boolean;
    }> = [];

    let nextPort = 50000;
    (globalThis as unknown as { wx: unknown }).wx = {
      createUDPSocket: () => {
        const entry = {
          id: sockets.length + 1,
          port: 0,
          listeners: [] as Listener[],
          closed: false
        };
        sockets.push(entry);
        return {
          bind(port?: number) {
            entry.port = port || nextPort++;
            return entry.port;
          },
          onMessage(cb: Listener) {
            entry.listeners.push(cb);
          },
          onError() {},
          send(opts: { address: string; port: number; message: string | ArrayBuffer }) {
            // 路由给其他所有未关闭的 socket（模拟局域网同网段收发）
            for (const other of sockets) {
              if (other === entry || other.closed) continue;
              if (opts.address === '255.255.255.255' || other.port === opts.port) {
                for (const fn of other.listeners) {
                  fn({
                    message:
                      typeof opts.message === 'string'
                        ? encodeUtf8ToArrayBuffer(opts.message)
                        : opts.message,
                    remoteInfo: { address: `192.168.1.${10 + entry.id}`, port: entry.port || LAN_UDP_PORT }
                  });
                }
              }
            }
          },
          close() {
            entry.closed = true;
          }
        };
      }
    };

    const hostAdapter = createLanUdpAdapter();
    const receivedOnHost: ScoreEvent[] = [];
    const peerCounts: number[] = [];

    const meta: CloudRoomMeta = {
      roomCode: 'LAN999',
      title: '桌游局域网房',
      initialScore: 0,
      quickSteps: [1, 5, 10],
      players: [
        { id: 'p1', name: '甲', color: '#FFD233', active: true },
        { id: 'p2', name: '乙', color: '#5EEAD4', active: true }
      ],
      hostClientId: 'host_dev',
      updatedAt: 1000
    };

    const unsubHost = hostAdapter.subscribe('LAN999', {
      onEvents: (evs) => receivedOnHost.push(...evs),
      onMetaUpdate: () => {},
      onStatusChange: () => {},
      onPeerCountChange: (c) => peerCounts.push(c),
      getSessionSnapshot: () => ({ meta, events: [] })
    });

    // 另一台设备在大厅扫描（注：同一测试进程 clientId 相同，模拟远端需发异 cid 包）
    const discovered: string[] = [];
    const stopScan = startLanRoomDiscovery((rooms) => {
      discovered.splice(0, discovered.length, ...rooms.map((r) => r.roomCode));
    });

    // 模拟另一台手机（不同 cid）发来 discover 和 score event
    const remoteSocket = sockets[0];
    for (const fn of remoteSocket.listeners) {
      fn({
        message: encodeUtf8ToArrayBuffer(
          JSON.stringify({
            t: 'ev',
            room: 'LAN999',
            cid: 'other_phone_2',
            events: [{ id: 'lan_ev_1', type: 'delta', playerId: 'p1', amount: 10, actor: '乙', createdAt: 2000 }]
          })
        ),
        remoteInfo: { address: '192.168.1.88', port: LAN_UDP_PORT }
      });
    }

    expect(receivedOnHost.map((e) => e.id)).toEqual(['lan_ev_1']);
    expect(peerCounts[peerCounts.length - 1]).toBe(1);

    stopScan();
    unsubHost();
  });

  it('Store 支持局域网开房、跨网开房以及 joinRoomAuto 自动降级探测', async () => {
    const cloudMeta: CloudRoomMeta = {
      roomCode: 'CLD888',
      title: '云端牌局',
      initialScore: 0,
      quickSteps: [1, 5, 10],
      players: [
        { id: 'p1', name: 'A', color: '#FFD233', active: true },
        { id: 'p2', name: 'B', color: '#5EEAD4', active: true }
      ],
      hostClientId: 'h1',
      updatedAt: 1000
    };
    const lanMeta: CloudRoomMeta = {
      ...cloudMeta,
      roomCode: 'LAN777',
      title: '局域网牌局'
    };

    const mockCloud: RoomSyncAdapter = {
      name: 'mock-cloud',
      isConfigured: () => true,
      createRoom: async () => cloudMeta,
      fetchRoom: async (code) => (code === 'CLD888' ? { meta: cloudMeta, events: [] } : null),
      pushEvents: async () => {},
      updateRoomMeta: async () => {},
      subscribe: (_code, handlers) => {
        handlers.onStatusChange('polling');
        return () => {};
      }
    };

    const mockLan: RoomSyncAdapter = {
      name: 'mock-lan',
      isConfigured: () => true,
      createRoom: async () => lanMeta,
      fetchRoom: async (code) => (code === 'LAN777' ? { meta: lanMeta, events: [] } : null),
      pushEvents: async () => {},
      updateRoomMeta: async () => {},
      subscribe: (_code, handlers) => {
        handlers.onStatusChange('lan-live');
        handlers.onPeerCountChange?.(2);
        return () => {};
      }
    };

    setScoreSyncAdapter(mockCloud);
    setLanSyncAdapter(mockLan);

    const store = useScoreboardStore();
    store.startNewSession({ title: '测试局', playerCount: 2 });

    // 开启局域网房间
    const lanCreated = await store.enableLanRoom();
    expect(lanCreated.ok).toBe(true);
    expect(store.activeSession?.syncMode).toBe('lan');
    expect(store.syncState).toBe('lan-live');
    expect(store.lanPeerCount).toBe(2);

    // 先退出再换房，重复加入本房不会创建第二份账本。
    const currentId = store.currentRoom!.id;
    expect((await store.joinRoomAuto('CLD888')).ok).toBe(false);
    expect((await store.joinRoomAuto('LAN777')).sessionId).toBe(currentId);
    await expect(store.switchRoomFromInvite(currentId, 'BAD')).rejects.toThrow('房间号');
    await expect(store.switchRoomFromInvite('stale', 'CLD888')).rejects.toThrow('已变更');
    expect((await store.switchRoomFromInvite(currentId, 'LAN777')).sessionId).toBe(currentId);
    store.saveFailed = true;
    await expect(store.switchRoomFromInvite(currentId, 'CLD888')).rejects.toThrow('已保留当前房间');
    expect(store.currentRoom?.id).toBe(currentId);
    store.saveFailed = false;
    const joinCloud = await store.switchRoomFromInvite(currentId, 'CLD888');
    expect(store.sessions.some(s => s.id === currentId)).toBe(true);
    expect(joinCloud.ok).toBe(true);
    expect(joinCloud.mode).toBe('cloud');
    expect(store.activeSession?.syncMode).toBe('cloud');

    // 云端查不到时，自动降级到局域网 UDP 进房
    store.selectSession(currentId);
    expect(store.currentRoom?.roomCode).toBe('CLD888');
    await store.exitCurrentRoom();
    const joinLanFallback = await store.joinRoomAuto('LAN777');
    expect(joinLanFallback.ok).toBe(true);
    expect(joinLanFallback.mode).toBe('lan');
    expect(store.activeSession?.syncMode).toBe('lan');
  });

  it('给别人加分自动扣自己分（零和），禁止给自己加分，且同浏览器重复进入自动识别身份不重复建人', () => {
    const store = useScoreboardStore();
    const myCid = getOrCreateClientId();
    store.startNewSession({
      title: '给分测试局',
      playerCount: 2,
      playerNames: ['大云', '阿明'],
      playerClientIds: [myCid, 'other_dev_2']
    });

    const [me, friend] = store.activeSession!.players;
    expect(resolveCurrentPlayerId(store.activeSession, myCid)).toBe(me.id);

    // 禁止给自己加分
    const selfGive = store.giveScore(me.id, me.id, 10, '大云');
    expect(selfGive).toBe(false);
    expect(store.activeBoard?.scoreMap[me.id]).toBe(0);

    // 给阿明 +5 -> 阿明 +5，大云 -5，保持零和
    const okGive = store.giveScore(me.id, friend.id, 5, '大云');
    expect(okGive).toBe(true);
    expect(store.activeBoard?.scoreMap[friend.id]).toBe(5);
    expect(store.activeBoard?.scoreMap[me.id]).toBe(-5);
    expect(store.activeBoard?.isZeroSum).toBe(true);

    // 同浏览器重复调用 joinOrUpdateSelfProfile 更新名片，不新增重复玩家
    const beforeCount = store.activeSession!.players.length;
    const res = store.joinOrUpdateSelfProfile({
      nickname: '大云Pro',
      avatarUrl: 'https://thirdwx.qlogo.cn/dayun.jpg'
    });
    expect(res.ok).toBe(true);
    expect(res.action).toBe('updated');
    expect(store.activeSession!.players.length).toBe(beforeCount);
    expect(store.activeSession!.players[0].name).toBe('大云Pro');
    expect(store.activeSession!.players[0].avatarUrl).toBe('https://thirdwx.qlogo.cn/dayun.jpg');
  });

  it('不限人数新增玩家，且新玩家绑定当前浏览器后重进可自动识别', () => {
    const store = useScoreboardStore();
    store.startNewSession({
      title: '大团建',
      playerCount: 15,
      playerClientIds: Array.from({ length: 15 }, (_, i) => `remote_dev_${i}`)
    });
    expect(store.activeSession?.players.length).toBe(15);

    store.activeSession!.syncMode = 'cloud';
    store.activeSession!.roomCode = 'ROOM99';

    // 当前浏览器首次进入他人房间 -> 自动作为第 16 人加入
    const joined = store.joinOrUpdateSelfProfile({
      nickname: '新朋友',
      avatarUrl: 'https://thirdwx.qlogo.cn/new.jpg'
    });
    expect(joined.action).toBe('joined');
    expect(store.activeSession!.players.length).toBe(16);

    // 再次识别当前浏览器 -> 直接认出是刚加入的第 16 人
    const recognizedId = resolveCurrentPlayerId(store.activeSession, getOrCreateClientId());
    expect(recognizedId).toBe(joined.playerId);
  });

  it('名片和计分板新增、改名均限制为 8 个字，保留完整的 Unicode 字符', () => {
    const eight = '一二三四五六七🐱';
    const longer = eight + '九';
    writeStorage('playbox_app_prefs_v1', { nickname: longer, avatarUrl: 'avatar' });
    const app = useAppStore();
    expect(app.nickname).toBe(eight);
    app.setNickname('  一二三四五六七八九  ');
    expect(app.nickname).toBe('一二三四五六七八');
    app.setProfile({ nickname: longer });
    expect(app.nickname).toBe(eight);
    expect(app.avatarUrl).toBe('avatar');
    const store = useScoreboardStore();
    store.startNewSession({ playerCount: 1, playerNames: [longer] });
    expect(store.activeSession!.players[0].name).toBe(eight);
    const playerId = store.addPlayer(longer)!;
    expect(store.activeSession!.players[1].name).toBe(eight);
    store.renamePlayer(playerId, '一二三四五六七八九');
    expect(store.activeSession!.players[1].name).toBe('一二三四五六七八');
  });

  it('网页版随机头像池与随机昵称池规模充足且支持不重复随机生成', () => {
    expect(PRESET_AVATARS.length).toBeGreaterThanOrEqual(192);
    expect(new Set(PRESET_AVATARS.map(a => a.emoji)).size).toBe(PRESET_AVATARS.length);
    expect(PRESET_AVATARS[47]).toEqual({ emoji: '🍀', bg: '#86EFAC' });
    const names = [
      ...NICKNAME_ADJECTIVES.flatMap(adj => NICKNAME_NOUNS.map(noun => adj + noun)),
      ...STANDALONE_NICKNAMES,
    ];
    expect(names.length).toBeGreaterThanOrEqual(12000);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every(name => Array.from(name).length <= NICKNAME_LIMIT)).toBe(true);

    const first = generateRandomWebProfile();
    expect(first.nickname.length).toBeGreaterThan(0);
    expect(first.nickname.length).toBeLessThanOrEqual(8);
    expect(first.avatarUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true);

    const nextAvatar = randomPresetAvatarUri(first.avatarUrl);
    expect(nextAvatar).not.toBe(first.avatarUrl);

    const nextName = randomPresetNickname(first.nickname);
    expect(nextName).not.toBe(first.nickname);
  });

  it('随机数连续相同时，换一换仍会跳过当前昵称和头像', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const first = generateRandomWebProfile();
      const next = generateRandomWebProfile(first);
      expect(next.nickname).not.toBe(first.nickname);
      expect(next.avatarUrl).not.toBe(first.avatarUrl);
      random.mockReturnValue(0.999999);
      expect(randomPresetNickname()).toBe(STANDALONE_NICKNAMES.at(-1));
    } finally {
      random.mockRestore();
    }
  });

  it('本地旧局不按日期或数量自动删除', () => {
    const now = 1_800_000_000_000;
    const expired = {
      id: 'old_1',
      roomCode: null,
      title: '过期老局',
      initialScore: 0,
      quickSteps: [1, 5, 10],
      players: [{ id: 'p1', name: 'A', color: '#FFD233', active: true }],
      events: [],
      syncMode: 'local' as const,
      hostClientId: 'dev_1',
      createdAt: now - 30 * 86400000 - 10_000,
      updatedAt: now - 30 * 86400000 - 1000
    };
    const freshList = Array.from({ length: 35 }, (_, i) => ({
      ...expired,
      id: `fresh_${i}`,
      title: `对局${i}`,
      updatedAt: now - i * 1000
    }));

    const pruned = sortedSessions([expired, ...freshList]);
    expect(pruned.some((s) => s.id === 'old_1')).toBe(true);
    expect(pruned.length).toBe(36);
    expect(pruned[0].id).toBe('fresh_0');
  });

  it('计分建房只调用云函数，不主动清理房间', async () => {
    saveCloudSyncConfig({
      provider: 'memfire',
      memfireUrl: 'https://demo.supabase.co',
      memfireAnonKey: 'anon-key-demo'
    });

    const calledUrls: string[] = [];
    (globalThis as unknown as {uni:unknown}).uni = {
      request: (opts: {url:string;data:{req:{code:string}};success:(res:{statusCode:number;data:unknown})=>void})=>{
        calledUrls.push(opts.url);
        opts.success({statusCode:200,data:{ticket:'test',meta:{roomCode:opts.data.req.code},events:[]}});
      }
    };
    const adapter = createMemfireAdapter();
    const sampleSession = {
      id: 'sb_m1',
      roomCode: 'MEM001',
      title: '测试房',
      initialScore: 0,
      quickSteps: [1, 5, 10],
      players: [{ id: 'p1', name: '大云', color: '#FFD233', active: true }],
      events: [],
      syncMode: 'cloud' as const,
      hostClientId: 'dev_1',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    await adapter.createRoom(sampleSession);
    await adapter.createRoom({ ...sampleSession, roomCode: 'MEM002' });

    expect(calledUrls).toEqual(Array(2).fill('https://demo.supabase.co/functions/v1/playbox?forceFunctionRegion=ap-southeast-2'));
  });

  it('离线待发队列（Outbox）在断网暂存、恢复在线后自动补发到云端', async () => {
    let isOffline = true;
    const pushedEvents: ScoreEvent[] = [];
    const emitter: { status?: (st: 'connecting' | 'live' | 'offline') => void } = {};

    const mockCloud: RoomSyncAdapter = {
      name: 'mock-outbox',
      isConfigured: () => true,
      createRoom: async (s) => ({
        roomCode: 'OUTBOX1',
        title: s.title,
        initialScore: s.initialScore,
        quickSteps: s.quickSteps,
        players: s.players,
        hostClientId: s.hostClientId,
        updatedAt: Date.now()
      }),
      fetchRoom: async () => null,
      pushEvents: async (_code, events) => {
        if (isOffline) {
          throw new Error('网络已断开');
        }
        pushedEvents.push(...events);
      },
      updateRoomMeta: async () => {},
      subscribe: (_code, handlers) => {
        emitter.status = (st) => handlers.onStatusChange(st);
        handlers.onStatusChange('offline');
        return () => {};
      }
    };

    setScoreSyncAdapter(mockCloud);
    const store = useScoreboardStore();
    store.startNewSession({
      title: '离线补发测试',
      playerCount: 2,
      playerNames: ['大云', '阿明']
    });
    await store.enableCloudRoom();

    const [me, friend] = store.activeSession!.players;
    // 断网期间给好友 +5 分
    store.giveScore(me.id, friend.id, 5, '大云');
    await Promise.resolve();
    await Promise.resolve();

    expect(pushedEvents.length).toBe(0);
    expect(store.activeSession?.pendingEventIds?.length).toBe(1);

    // 网络恢复，状态变为 live -> 自动补发离线流水
    isOffline = false;
    emitter.status?.('live');
    await Promise.resolve();
    await Promise.resolve();

    expect(pushedEvents.length).toBe(1);
    expect(store.activeSession?.pendingEventIds).toBeUndefined();
  });

  it('并发进房时按 player.id 无冲突合并玩家列表并自动回写并集自愈', async () => {
    const localPlayers = [
      { id: 'p_host', name: '房主', color: '#FFD233', active: true, avatarUrl: 'data:local' },
      { id: 'p_a', name: '玩家A', color: '#5EEAD4', active: true }
    ];
    const remotePlayers = [
      { id: 'p_host', name: '房主', color: '#FFD233', active: true },
      { id: 'p_b', name: '玩家B', color: '#7CC4FF', active: true }
    ];

    const res = mergePlayers(localPlayers, remotePlayers);
    expect(res.hasLocalOnlyPlayers).toBe(true);
    expect(res.players.map((p) => p.id)).toEqual(['p_host', 'p_b', 'p_a']);
    // 远端缺头像时保留本地头像
    expect(res.players[0].avatarUrl).toBe('data:local');

    // 验证 Store 收到远端缺失本地玩家的 meta 时，自动合并并回写云端
    const updatedMetas: CloudRoomMeta[] = [];
    const metaEmitter: { send?: (m: CloudRoomMeta) => void } = {};
    const mockCloud: RoomSyncAdapter = {
      name: 'mock-merge',
      isConfigured: () => true,
      createRoom: async (s) => ({
        roomCode: 'MERGE1',
        title: s.title,
        initialScore: s.initialScore,
        quickSteps: s.quickSteps,
        players: s.players,
        hostClientId: s.hostClientId,
        updatedAt: Date.now()
      }),
      fetchRoom: async () => null,
      pushEvents: async () => {},
      updateRoomMeta: async (_code, meta) => {
        updatedMetas.push(meta);
      },
      subscribe: (_code, handlers) => {
        metaEmitter.send = (m) => handlers.onMetaUpdate(m);
        handlers.onStatusChange('live');
        return () => {};
      }
    };

    setScoreSyncAdapter(mockCloud);
    const store = useScoreboardStore();
    store.startNewSession({ title: '并发进房', playerCount: 1, playerNames: ['房主'] });
    await store.enableCloudRoom();
    const hostPlayer = store.activeSession!.players[0];

    // 本地加入玩家A
    store.addPlayer('玩家A');
    const beforeHealCalls = updatedMetas.length;

    // 模拟另一台手机同时加入玩家B，推送了不含玩家A的旧快照
    metaEmitter.send?.({
      roomCode: 'MERGE1',
      title: '并发进房',
      initialScore: 0,
      quickSteps: [1, 5, 10],
      players: [hostPlayer, { id: 'p_b', name: '玩家B', color: '#7CC4FF', active: true }],
      hostClientId: hostPlayer.clientId || '',
      updatedAt: Date.now()
    });
    await Promise.resolve();
    await Promise.resolve();

    // 最终本地同时保留房主、玩家B、玩家A，并触发了一次自愈回写
    expect(store.activeSession?.players.length).toBe(3);
    expect(updatedMetas.length).toBeGreaterThan(beforeHealCalls);
    expect(updatedMetas[updatedMetas.length - 1].players.length).toBe(3);
  });

  it('按手机品牌与浏览器 UA 生成精准的桌面快捷方式权限指引', () => {
    const hwUa = 'Mozilla/5.0 (Linux; Android 12; HUAWEI ALN-AL00) AppleWebKit/537.36 EdgA/120.0.0.0 Mobile Safari/537.36';
    expect(detectBrowserLabel(hwUa)).toBe('Edge 浏览器');
    const hwGuide = getBrandShortcutGuide(hwUa);
    expect(hwGuide.content).toContain('华为 / 荣耀手机');
    expect(hwGuide.content).toContain('Edge 浏览器');

    const miUa = 'Mozilla/5.0 (Linux; Android 14; Xiaomi 14) Chrome/124.0.0.0 Mobile Safari/537.36';
    expect(getBrandShortcutGuide(miUa).content).toContain('小米 / 红米手机');

    const wxUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) MicroMessenger/8.0.47';
    expect(getBrandShortcutGuide(wxUa, true).content).toContain('在默认浏览器打开');
  });
});
