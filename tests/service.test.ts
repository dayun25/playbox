import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMemoryStorage } from '@/shared/utils/storage';
import { diagnostics, recordFault, recentTimings } from '@/shared/utils/diagnostics';
import { pollDelay, rpc } from '@/shared/utils/rpc';
import { subscribeSignal } from '@/shared/utils/roomSignal';
import { saveCloudSyncConfig } from '@/shared/utils/cloudConfig';
import { createMemfireAdapter } from '@/packages/scoreboard/sync/memfire';
import type { ScoreEvent } from '@/packages/scoreboard/types';

const cfg = { url: 'https://example.invalid', anonKey: 'sb_publishable_demo' };
const code = 'SCORE1';
const page = {
  ticket: 'not-a-real-token',
  signal: 'signal',
  accessId: 'id',
  host: false,
  meta: { roomCode: code },
  events: [],
  cursor: 0,
  version: 1,
};
describe('联机接口与最小日志', () => {
  beforeEach(() => {
    clearMemoryStorage();
    saveCloudSyncConfig({ provider: 'memfire', memfireUrl: cfg.url, memfireAnonKey: cfg.anonKey });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    clearMemoryStorage();
  });
  it('拒绝明文地址，限流错误不记录请求和响应', async () => {
    const request = vi.fn((o) => o.success({ statusCode: 429, data: { message: 'private response' } }));
    vi.stubGlobal('uni', { request });
    await expect(rpc({ ...cfg, url: 'http://example.invalid' }, 'party', {})).rejects.toThrow('HTTPS');
    expect(request).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++)
      await expect(rpc(cfg, 'score', { name: 'private', ticket: page.ticket, code })).rejects.toThrow(
        '频繁',
      );
    expect(request.mock.calls[0][0].header.Authorization).toBeUndefined();
    expect(diagnostics()[0]).toMatchObject({ count: 2, fault: 'limited' });
    expect(JSON.stringify(diagnostics())).not.toMatch(/private|SCORE1|token|example|publishable/);
  });
  it('限制本地日志条数和可见期限，空闲与断网时降低同步频率', () => {
    vi.useFakeTimers();
    for (let i = 0; i < 40; i++) recordFault(i % 2 ? 'local' : 'score', 'network');
    expect(diagnostics()).toHaveLength(30);
    vi.advanceTimersByTime(8 * 86400000);
    expect(diagnostics()).toEqual([]);
    expect([0, 30000, 120000, 300000].map((i) => pollDelay(i))).toEqual([3000, 6000, 15000, 30000]);
    expect(pollDelay(0, 7)).toBe(60000);
  });
  it('只保留写操作和 ping 的性能摘要，兼容旧云函数和不同大小写的响应头', async () => {
    vi.useFakeTimers();
    const request = vi.fn((o) => {
      vi.advanceTimersByTime(850);
      o.success({
        statusCode: 200,
        header: {
          'server-timing': 'edge;dur=301.7, begin;dur=56, sql;dur=190, finish;dur=51',
          'X-Playbox-Id': '28a7dcb1-1e0',
          'set-cookie': 'private',
        },
        data: { ok: true, word: 'private' },
      });
    });
    vi.stubGlobal('uni', { request });
    await rpc(cfg, 'party', { action: 'vote', ticket: 'private', target: 'private' });
    await rpc(cfg, 'party', { action: 'read', ticket: 'private' });
    await rpc(cfg, 'party', { action: 'private' });
    const log = recentTimings();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      action: 'vote',
      total: 850,
      edge: 302,
      begin: 56,
      sql: 190,
      id: '28a7dcb1-1e0',
    });
    expect(JSON.stringify(log)).not.toMatch(/private|ticket|cookie|target|word/);
    vi.stubGlobal('uni', { request: (o: any) => o.success({ statusCode: 200, data: { ok: true } }) });
    await rpc(cfg, 'score', { action: 'ping' });
    expect(recentTimings()[0].edge).toBeUndefined();
  });
  it('游标翻页、凭证复用、离线队列分批上传', async () => {
    const request = vi.fn((o) => {
      const req = o.data.req;
      if (req.action === 'push')
        return o.success({ statusCode: 200, data: { ok:true, acceptedIds:req.events.map((e: ScoreEvent) => e.id) } });
      o.success({
        statusCode: 200,
        data:
          req.action === 'join'
            ? { ...page, more: true, cursor: 7, events: [{ id: 'a' }] }
            : { ...page, more: false, cursor: 8, events: [{ id: 'b' }] },
      });
    });
    vi.stubGlobal('uni', { request });
    const adapter = createMemfireAdapter();
    const res = await adapter.fetchRoom(code);
    expect(res?.events.map((x) => x.id)).toEqual(['a', 'b']);
    expect(request.mock.calls[1][0].data.req).toMatchObject({
      action: 'sync',
      after: 7,
      ticket: page.ticket,
    });
    const events: ScoreEvent[] = Array.from({ length: 111 }, (_, n) => ({
      type: 'reset',
      actor: '我',
      id: 'e' + n,
      createdAt: n,
    }));
    await adapter.pushEvents(code, events);
    expect(request.mock.calls.slice(2).map(([o]) => o.data.req.events.length)).toEqual([50, 50, 11]);
    expect(request.mock.calls[1][0].url).toBe(cfg.url + '/rest/v1/rpc/playbox_read');
    expect(request.mock.calls.filter(([o]) => o.url.endsWith('/functions/v1/playbox?forceFunctionRegion=ap-southeast-2'))).toHaveLength(4);
    expect(request.mock.calls[0][0].data.service).toBe('score');
  });
  it('建房、加入、投票和测速都指定悉尼，两个游戏的轮询直连查询接口', async () => {
    const request = vi.fn(o => o.success({ statusCode: 200, data: { ok: true } }));
    vi.stubGlobal('uni', { request });
    for (const action of ['create', 'join', 'vote']) await rpc(cfg, 'party', { action });
    await rpc(cfg, 'score', { action: 'ping' });
    await rpc(cfg, 'party', { action: 'read' });
    await rpc(cfg, 'score', { action: 'sync' });
    expect(request.mock.calls.map(([o]) => o.url)).toEqual([
      ...Array(4).fill(cfg.url + '/functions/v1/playbox?forceFunctionRegion=ap-southeast-2'),
      ...Array(2).fill(cfg.url + '/rest/v1/rpc/playbox_read'),
    ]);
  });
  it('订阅恢复扫描后只同步增量，关闭页面停止请求', async () => {
    vi.useFakeTimers();
    const request = vi.fn((o) =>
      o.success({
        statusCode: 200,
        data: o.data.req.action === 'join' ? { ...page, cursor: 10 } : { unchanged: true },
      }),
    );
    vi.stubGlobal('uni', { request });
    const stop = createMemfireAdapter().subscribe(code, {
      onStatusChange: vi.fn(),
      onMetaUpdate: vi.fn(),
      onEvents: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(3200);
    expect(request.mock.calls[1][0].data.req).toMatchObject({ action: 'sync', after: 10, version: 1 });
    stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('实时通道只传无业务内容的版本信号，断线回退轮询', async () => {
    vi.useFakeTimers();
    const request = vi.fn((o) =>
      o.success({
        statusCode: 200,
        data: o.data.req.action === 'join' ? page : { unchanged: true },
      }),
    );
    const socket = {
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onError: vi.fn(),
      onMessage: vi.fn(),
      send: vi.fn(),
      close: vi.fn(),
    };
    vi.stubGlobal('uni', { request, connectSocket: () => socket });
    const status = vi.fn();
    const stop = createMemfireAdapter().subscribe(code, {
      onStatusChange: status,
      onMetaUpdate: vi.fn(),
      onEvents: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    socket.onOpen.mock.calls[0][0]();
    const payload = socket.send.mock.calls[0][0].data;
    expect(payload).toContain('playbox_signals');
    expect(payload).not.toMatch(/SCORE1|not-a-real-token|score_events/);
    const receive = socket.onMessage.mock.calls[0][0];
    receive({ data: JSON.stringify({ event: 'system', payload: { status: 'ok' } }) });
    await vi.advanceTimersByTimeAsync(300);
    expect(status).toHaveBeenCalledWith('live');
    receive({
      data: JSON.stringify({
        event: 'postgres_changes',
        payload: { data: { record: { signal: 'signal' } } },
      }),
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(request).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4800);
    expect(request).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).toHaveBeenCalledTimes(4);
    expect(request.mock.calls[3][0].data.req).toMatchObject({ action:'sync', after:0, version:1 });
    socket.onClose.mock.calls[0][0]();
    await vi.advanceTimersByTimeAsync(3100);
    expect(request).toHaveBeenCalledTimes(5);
    expect(status).toHaveBeenLastCalledWith('polling');
    stop();
  });
  it('流水恰好满一页时允许终止空页，不能丢掉此前的 100 笔', async () => {
    const events = Array.from({length:100}, (_,i) => ({ id:'e'+i }));
    const request = vi.fn(o => o.success({statusCode:200,data:{
      ...page,cursor:100,more:o.data.req.action==='join',
      events:o.data.req.action==='join'?events:[],
    }}));
    vi.stubGlobal('uni',{request});
    const result = await createMemfireAdapter().fetchRoom(code);
    expect(result?.events).toEqual(events);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('进房资料尚未提交时跳过名单，下次必须重读名单但不重放已接收的流水', async () => {
    vi.useFakeTimers();
    const request = vi.fn(o => o.success({ statusCode: 200, data: {
      ...page, cursor: 8, version: 6, events: o.data.req.after === 8 ? [] : [{ id: 'e8' }],
    } }));
    vi.stubGlobal('uni', { request });
    const onEvents = vi.fn();
    const stop = createMemfireAdapter().subscribe(code, {
      onEvents, onStatusChange: vi.fn(), onMetaUpdate: vi.fn().mockReturnValueOnce(false),
    });
    await vi.advanceTimersByTimeAsync(6100);
    expect(request.mock.calls[1][0].data.req.after).toBe(8);
    expect(request.mock.calls[1][0].data.req.version).toBeUndefined();
    expect(request.mock.calls[2][0].data.req.version).toBe(6);
    expect(onEvents).toHaveBeenCalledTimes(1);
    stop();
  });
  it('卧底通道仅触发核对，忽略其他频道，心跳超时自动重连，退出后停止', async () => {
    vi.useFakeTimers();
    const socket = { onOpen: vi.fn(), onClose: vi.fn(), onError: vi.fn(),
      onMessage: vi.fn(), send: vi.fn(), close: vi.fn() };
    const connectSocket = vi.fn(() => socket);
    vi.stubGlobal('uni', { connectSocket });
    const changed = vi.fn(), status = vi.fn();
    const stop = subscribeSignal(cfg, { party:'room-signal' }, changed, status);
    socket.onOpen.mock.calls[0][0]();
    const { ref, topic } = JSON.parse(socket.send.mock.calls[0][0].data);
    const receive = socket.onMessage.mock.calls[0][0];
    receive({ data: JSON.stringify({ topic, ref, event:'phx_reply', payload:{ status:'ok' } }) });
    expect(status).toHaveBeenLastCalledWith(true);
    const payload = { event:'changed', payload:{ votedIds:['untrusted'] } };
    receive({ data: JSON.stringify({ topic:'wrong', event:'broadcast', payload }) });
    receive({ data: JSON.stringify({ topic, event:'broadcast', payload }) });
    expect(changed.mock.calls).toEqual([[],[]]);
    await vi.advanceTimersByTimeAsync(26500);
    expect(status).toHaveBeenLastCalledWith(false);
    await vi.advanceTimersByTimeAsync(6000);
    expect(connectSocket).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(90000);
    expect(connectSocket).toHaveBeenCalledTimes(2);
  });
  it('计分增量复用本房名单且不受外部修改污染', async () => {
    const request = vi.fn(o => o.success({ statusCode:200, data: {
      ...page, playersTag:'cache', meta:{ roomCode:code,
        players:o.data.req.playersTag ? null : [{ id:'p', name:'甲', avatarUrl:'avatar' }] },
    } }));
    vi.stubGlobal('uni', { request });
    const adapter = createMemfireAdapter();
    const first = await adapter.fetchRoom(code);
    first!.meta.players[0].name = '已编辑';
    const second = await adapter.fetchRoom(code);
    expect(request.mock.calls[1][0].data.req.playersTag).toBe('cache');
    expect(second!.meta.players[0].name).toBe('甲');
    expect(second!.meta.players[0].avatarUrl).toBe('avatar');
  });
});
