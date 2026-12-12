import { readStorage, writeStorage } from './storage';

const key = 'playbox_diagnostics_v1';
type Fault = 'network' | 'server' | 'configuration' | 'limited' | 'rejected' | 'storage';
type Service = 'score' | 'party' | 'local' | 'unicloud';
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
export function showDiagnostics() {
  const names = { score: '计分板', party: '卧底', local: '本地', unicloud: '支付宝云' };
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
  uni.showModal({
    title: '本机诊断 · 近 7 天',
    content: lines.join('\n') || '暂无同步或存储错误',
    showCancel: false,
  });
}
