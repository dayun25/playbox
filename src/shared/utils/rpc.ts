import { type MemfireConfig } from './memfireConfig';
import { getOrCreateClientId } from './id';
import { recordFault, recordTiming } from './diagnostics';

// Keep transactional writes near the database. The query parameter also works with H5 CORS.
const region = import.meta.env?.VITE_SUPABASE_FUNCTION_REGION || 'ap-southeast-2';
const edgePath = '/functions/v1/playbox?forceFunctionRegion=' + encodeURIComponent(region);

export function pollDelay(idle: number, failures = 0) {
  if (failures) return Math.min(60000, 3000 * 2 ** Math.min(failures, 5));
  return idle >= 300000 ? 30000 : idle >= 120000 ? 15000 : idle >= 30000 ? 6000 : 3000;
}
export function rpc<T>(
  cfg: MemfireConfig,
  service: 'score' | 'party' | 'feedback',
  req: Record<string, unknown>,
): Promise<T> {
  const { url, anonKey } = cfg;
  return new Promise((resolve, reject) => {
    function fail(message: string, kind: Parameters<typeof recordFault>[1]) {
      recordFault(service, kind);
      reject(new Error(message));
    }
    if (
      !/^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?$/i.test(url) ||
      !anonKey ||
      anonKey.startsWith('sb_secret_')
    )
      return fail('请配置 HTTPS 项目地址和公开密钥', 'configuration');
    const header: Record<string, string> = { apikey: anonKey, 'Content-Type': 'application/json' };
    if (!anonKey.startsWith('sb_publishable_')) header.Authorization = 'Bearer ' + anonKey;
    const read = (service === 'score' && req.action === 'sync') || (service === 'party' && req.action === 'read');
    const started = import.meta.env.DEV && !read ? Date.now() : 0;
    uni.request({
      url: url + (read ? '/rest/v1/rpc/playbox_read' : edgePath),
      method: 'POST',
      timeout: service === 'feedback' ? 15000 : 10000,
      header,
      data: read ? { req } : { service, req: { ...req, device: getOrCreateClientId() } },
      success(res) {
        if (import.meta.env.DEV && !read) recordTiming(service, req.action, started, res.statusCode, res.header || {});
        const d = res.data as {
          error?: string;
          limited?: boolean;
          code?: string;
          message?: string;
        } | null;
        if (res.statusCode === 200 && d && typeof d === 'object' && !d.error) return resolve(d as T);
        if (res.statusCode === 429 || d?.limited) return fail('操作频繁，请稍后重试', 'limited');
        if (service === 'feedback' && d?.error === '服务类型无效')
          return fail('反馈服务暂未开启', 'configuration');
        if (res.statusCode === 404)
          return fail(read ? '请先安装数据库升级脚本' : '请先部署 playbox 云函数', 'configuration');
        if (d?.error || d?.code === 'P0001')
          return fail(d.error || d.message || '操作未完成', 'rejected');
        fail('联机服务异常，请检查配置并稍后重试', 'server');
      },
      fail() {
        if (import.meta.env.DEV && !read) recordTiming(service, req.action, started, 0);
        fail(service === 'feedback'
          ? '网络不稳定，未能确认提交结果。请先查看问题列表，避免重复提交。'
          : '网络不稳定，请检查连接后重试', 'network');
      },
    });
  });
}
