import { readStorage, writeStorage } from './storage';

const key = 'playbox_diagnostics_v1';
const perfKey = 'playbox_timing_v1';
const actionNames = {
  submit: '提交',
  ping: '连接测试',
  create: '建房',
  join: '加入',
  start: '发牌',
  vote: '投票',
  push: '记分',
  profile: '名片',
  meta: '房间设置',
  kick: '移出',
  close: '解散',
  leave: '退出',
  reset: '重开',
};
interface TimingEntry {
  at: number;
  service: 'score' | 'party' | 'feedback';
  action: keyof typeof actionNames;
  status: number;
  total: number;
  edge?: number;
  begin?: number;
  sql?: number;
  id?: string;
}
export function recentTimings(): TimingEntry[] {
  if (!import.meta.env.DEV) return [];
  const saved = readStorage<TimingEntry[]>(perfKey, []);
  return Array.isArray(saved)
    ? saved.filter((x) => x && x.at > Date.now() - 7 * 86400000).slice(0, 20)
    : [];
}

// Keep only operation labels, numeric timings and the server-generated correlation ID.
export function recordTiming(
  service: TimingEntry['service'],
  action: unknown,
  started: number,
  status: number,
  headers: Record<string, unknown> = {},
) {
  if (!import.meta.env.DEV) return;
  if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(actionNames, action)) return;
  const header = (name: string) =>
    String(headers[Object.keys(headers).find((k) => k.toLowerCase() === name) || ''] || '');
  const timing = header('server-timing');
  const metric = (name: string) => {
    const value = timing.match(new RegExp('(?:^|,\\s*)' + name + ';dur=([0-9.]+)'))?.[1];
    return value && Number.isFinite(Number(value)) ? Math.round(Number(value)) : undefined;
  };
  const id = header('x-playbox-id');
  const at = Date.now();
  const entry: TimingEntry = {
    service,
    action: action as TimingEntry['action'],
    at,
    status,
    total: Math.max(0, at - started),
    edge: metric('edge'),
    begin: metric('begin'),
    sql: metric('sql'),
    id: /^[0-9a-f]{8}-[0-9a-f]{3}$/.test(id) ? id : undefined,
  };
  writeStorage(perfKey, [entry, ...recentTimings().slice(0, 19)]);
}
type Fault = 'network' | 'server' | 'configuration' | 'limited' | 'rejected' | 'storage';
type Service = TimingEntry['service'] | 'local' | 'unicloud';
const names = { score: '计分板', party: '卧底', feedback: '问题反馈', local: '本地', unicloud: '支付宝云' };
interface Entry {
  at: number;
  service: Service;
  fault: Fault;
  count: number;
}
export function diagnostics(): Entry[] {
  const saved = readStorage<Entry[]>(key, []);
  return Array.isArray(saved)
    ? saved.filter((x) => x && x.at > Date.now() - 7 * 86400000).slice(0, 30)
    : [];
}
// Do not accept user strings, URLs, stack traces, SQL errors or request/response bodies.
export function recordFault(service: Service, fault: Fault) {
  const list = diagnostics();
  const now = Date.now();
  if (list[0]?.service === service && list[0].fault === fault && now - list[0].at < 60000)
    list[0].count++;
  else list.unshift({ at: now, service, fault, count: 1 });
  writeStorage(key, list.slice(0, 30));
}
type Probe = () => Promise<{ ok: boolean; message: string }>;

export function showDiagnostics(probe?: Probe) {
  if (!import.meta.env.DEV) return;
  const labels = {
    network: '网络中断',
    server: '服务异常',
    configuration: '配置错误',
    limited: '触发限流',
    rejected: '操作被拒',
    storage: '存储失败',
  };
  const lines = diagnostics()
    .slice(0, 6)
    .map(
      (x) =>
        new Date(x.at).toLocaleString() +
        ' ' +
        names[x.service] +
        ' ' +
        labels[x.fault] +
        ' ×' +
        x.count,
    );

  const canView = !!probe || recentTimings().length > 0;
  uni.showModal({
    title: '本机诊断 · 近 7 天',
    content: lines.join('\n') || '暂无同步或存储错误',
    showCancel: canView,
    cancelText: '关闭',
    confirmText: canView ? '查看耗时' : '确定',
    success(res) {
      if (res.confirm && canView) showTimings(probe);
    },
  });
}

function showTimings(probe?: Probe) {
  const entries = recentTimings().slice(0, 4).map(t => {
    const name = t.action === 'ping' ? '连接测试' : names[t.service] + ' · ' + actionNames[t.action];
    const status = t.status === 200 ? '' : t.status ? ' HTTP ' + t.status : ' 网络失败';
    const head = name + ' ' + t.total + 'ms' + status;
    const detail = t.edge == null ? '无服务端计时' :
      '云端 ' + t.edge + 'ms，含连接及开事务 ' + (t.begin ?? '—') + 'ms、SQL ' + (t.sql ?? '—') + 'ms';
    return [head, detail, t.id].filter(Boolean).join('\n');
  });
  uni.showModal({
    title: '最近操作耗时',
    content: entries.join('\n\n') || '暂无记录。可测试悉尼云函数的往返耗时，不会创建房间。',
    showCancel: !!probe,
    cancelText: '关闭',
    confirmText: probe ? '测试延迟' : '确定',
    async success(res) {
      if (!res.confirm || !probe) return;
      uni.showLoading({ title: '正在测速…', mask: true });
      try {
        const result = await probe();
        uni.hideLoading();
        if (result.ok) showTimings(probe);
        else uni.showToast({ title: result.message, icon: 'none' });
      } catch {
        uni.hideLoading();
        uni.showToast({ title: '测速失败，请稍后重试', icon: 'none' });
      }
    },
  });
}
