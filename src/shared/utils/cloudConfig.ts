import { readStorage, writeStorage } from './storage';

const CLOUD_CONFIG_KEY = 'playbox_cloud_config_v2';
const LEGACY_MEMFIRE_KEY = 'playbox_memfire_override_v1';
const sydneyHost = 'hqieuioodtuudbytihzw.supabase.co';
const tokyoUrl = 'https://pwsfzabmeaqdjbqapmri.supabase.co';

export type CloudProvider = 'unicloud' | 'wxcloud' | 'memfire';

export interface CloudSyncConfig {
  provider: CloudProvider;
  /** uniCloud 支付宝云云函数 URL 化地址，例如 https://{spaceId}.api-hz.cloudbasefunction.cn/score-sync */
  unicloudEndpoint: string;
  /** 可选：自定义安全口令，防止免费云函数额度被外部恶意刷爆 */
  unicloudToken: string;
  /** 省额度轮询基线间隔（秒）：0 表示仅操作时同步+手动刷新，默认 12 秒（闲置自动降频） */
  pollIntervalSec: number;
  /** 微信云开发环境 ID（形如 cloud1-xxxxxxxx） */
  wxcloudEnvId: string;
  /** 兼容 MemFire Cloud / 原版 Supabase */
  memfireUrl: string;
  memfireAnonKey: string;
}

export interface MemfireConfig {
  url: string;
  anonKey: string;
}

function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isPlaceholderValue(val: string): boolean {
  if (!val) return true;
  return (
    val.includes('your-project-ref') ||
    val.includes('your-memfire-anon-key') ||
    val.includes('your-space-id') ||
    val.includes('your-optional-token') ||
    val.includes('your-wxcloud-env-id')
  );
}

function isValidProvider(val: unknown): val is CloudProvider {
  return val === 'unicloud' || val === 'wxcloud' || val === 'memfire';
}

function sanitizePollInterval(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 12;
  if (num <= 0) return 0;
  return Math.max(5, Math.min(60, Math.round(num)));
}

export function getCloudSyncConfig(): CloudSyncConfig {
  const saved = readStorage<Partial<CloudSyncConfig> | null>(CLOUD_CONFIG_KEY, null);
  const legacy = readStorage<Partial<MemfireConfig> | null>(LEGACY_MEMFIRE_KEY, null);

  const envProvider = (import.meta.env?.VITE_CLOUD_PROVIDER || '').trim().toLowerCase();
  const envUniEndpoint = normalizeUrl(import.meta.env?.VITE_UNICLOUD_ENDPOINT || '');
  const envUniToken = (import.meta.env?.VITE_UNICLOUD_TOKEN || '').trim();
  const envPoll = import.meta.env?.VITE_CLOUD_POLL_INTERVAL_SEC;
  const envWxEnvId = (import.meta.env?.VITE_WXCLOUD_ENV_ID || '').trim();
  const envMemUrl = normalizeUrl(
    import.meta.env?.VITE_SUPABASE_URL || import.meta.env?.VITE_MEMFIRE_URL || ''
  );
  const envMemKey = (
    import.meta.env?.VITE_SUPABASE_ANON_KEY || import.meta.env?.VITE_MEMFIRE_ANON_KEY || ''
  ).trim();

  const rawUniEndpoint = normalizeUrl(
    saved?.unicloudEndpoint !== undefined ? saved.unicloudEndpoint : envUniEndpoint
  );
  const unicloudEndpoint = isPlaceholderValue(rawUniEndpoint) ? '' : rawUniEndpoint;

  const rawUniToken = (
    saved?.unicloudToken !== undefined ? saved.unicloudToken : envUniToken
  ).trim();
  const unicloudToken = isPlaceholderValue(rawUniToken) ? '' : rawUniToken;

  const rawWxEnvId = (
    saved?.wxcloudEnvId !== undefined ? saved.wxcloudEnvId : envWxEnvId
  ).trim();
  const wxcloudEnvId = isPlaceholderValue(rawWxEnvId) ? '' : rawWxEnvId;

  const storedUrl = normalizeUrl(
    saved?.memfireUrl !== undefined
      ? saved.memfireUrl
      : legacy?.url !== undefined
        ? legacy.url
        : envMemUrl
  );
  // Ignore a cached copy of the previous web deployment's settings, but keep custom projects.
  const moved = envMemUrl === tokyoUrl && storedUrl === 'https://' + sydneyHost;
  const rawMemUrl = moved ? envMemUrl : storedUrl;
  const rawMemKey = moved ? envMemKey : (
    saved?.memfireAnonKey !== undefined
      ? saved.memfireAnonKey
      : legacy?.anonKey !== undefined
        ? legacy.anonKey
        : envMemKey
  ).trim();

  const memfireValid = !isPlaceholderValue(rawMemUrl) && !isPlaceholderValue(rawMemKey);
  const memfireUrl = memfireValid ? rawMemUrl : '';
  const memfireAnonKey = memfireValid ? rawMemKey : '';

  let provider: CloudProvider;
  if (isValidProvider(saved?.provider)) {
    provider = saved.provider;
  } else if (isValidProvider(envProvider)) {
    provider = envProvider;
  } else if (unicloudEndpoint) {
    provider = 'unicloud';
  } else if (wxcloudEnvId) {
    provider = 'wxcloud';
  } else if (memfireValid) {
    provider = 'memfire';
  } else {
    provider = 'unicloud';
  }

  const pollIntervalSec = sanitizePollInterval(
    saved?.pollIntervalSec !== undefined
      ? saved.pollIntervalSec
      : envPoll !== undefined && envPoll !== ''
        ? envPoll
        : 12
  );

  return {
    provider,
    unicloudEndpoint,
    unicloudToken,
    pollIntervalSec,
    wxcloudEnvId,
    memfireUrl,
    memfireAnonKey
  };
}

export function isCloudSyncConfigured(cfg: CloudSyncConfig = getCloudSyncConfig()): boolean {
  if (cfg.provider === 'unicloud') {
    return Boolean(cfg.unicloudEndpoint);
  }
  if (cfg.provider === 'wxcloud') {
    return Boolean(cfg.wxcloudEnvId);
  }
  return Boolean(cfg.memfireUrl && cfg.memfireAnonKey);
}

export function getActiveCloudProviderLabel(cfg: CloudSyncConfig = getCloudSyncConfig()): string {
  if (!isCloudSyncConfigured(cfg)) return '未配置云端';
  if (cfg.provider === 'unicloud') return '支付宝云 · 省额度';
  if (cfg.provider === 'wxcloud') return '微信云开发 · 实时';
  return 'MemFire / Supabase';
}

export function saveCloudSyncConfig(patch: Partial<CloudSyncConfig>): CloudSyncConfig {
  const current = getCloudSyncConfig();
  const next: CloudSyncConfig = {
    provider: isValidProvider(patch.provider) ? patch.provider : current.provider,
    unicloudEndpoint:
      patch.unicloudEndpoint !== undefined ? normalizeUrl(patch.unicloudEndpoint) : current.unicloudEndpoint,
    unicloudToken:
      patch.unicloudToken !== undefined ? patch.unicloudToken.trim() : current.unicloudToken,
    pollIntervalSec:
      patch.pollIntervalSec !== undefined
        ? sanitizePollInterval(patch.pollIntervalSec)
        : current.pollIntervalSec,
    wxcloudEnvId:
      patch.wxcloudEnvId !== undefined ? patch.wxcloudEnvId.trim() : current.wxcloudEnvId,
    memfireUrl: patch.memfireUrl !== undefined ? normalizeUrl(patch.memfireUrl) : current.memfireUrl,
    memfireAnonKey:
      patch.memfireAnonKey !== undefined ? patch.memfireAnonKey.trim() : current.memfireAnonKey
  };
  writeStorage(CLOUD_CONFIG_KEY, next);
  return next;
}

export function getMemfireConfig(): MemfireConfig {
  const cfg = getCloudSyncConfig();
  return {
    url: cfg.memfireUrl,
    anonKey: cfg.memfireAnonKey
  };
}

// Sydney used unscoped keys. Its seat credentials must never be replayed in Tokyo.
export function roomStorageKey(key: string): string {
  return getMemfireConfig().url === tokyoUrl ? key + ':pwsfzabmeaqdjbqapmri' : key;
}

export function saveMemfireConfigOverride(cfg: MemfireConfig): void {
  saveCloudSyncConfig({
    provider: cfg.url.trim() && cfg.anonKey.trim() ? 'memfire' : 'unicloud',
    memfireUrl: cfg.url,
    memfireAnonKey: cfg.anonKey
  });
}
