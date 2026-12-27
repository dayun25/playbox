/**
 * 跨网云同步路由器：根据配置自动切换 uniCloud（支付宝云）、微信云开发（CloudBase）或 MemFire / Supabase
 */

import { getCloudSyncConfig, isCloudSyncConfigured } from '@/shared/utils/cloudConfig';
import { createMemfireAdapter } from './memfire';
import { createUniCloudAdapter } from './unicloud';
import { createWxCloudAdapter } from './wxcloud';
import type { RoomSyncAdapter } from './types';

export function createCloudRouterAdapter(): RoomSyncAdapter {
  const unicloud = createUniCloudAdapter();
  const wxcloud = createWxCloudAdapter();
  const memfire = createMemfireAdapter();

  function pick(): RoomSyncAdapter {
    const cfg = getCloudSyncConfig();
    if (cfg.provider === 'wxcloud') return wxcloud;
    if (cfg.provider === 'memfire') return memfire;
    return unicloud;
  }

  return {
    get name() {
      return pick().name;
    },
    isConfigured: () => {
      const cfg = getCloudSyncConfig();
      if (!isCloudSyncConfigured(cfg)) return false;
      if (cfg.provider === 'wxcloud') {
        return wxcloud.isConfigured();
      }
      return true;
    },
    leaveRoom: async (code) => { await pick().leaveRoom?.(code); },
    setArchived: async (code, archived, version) => {
      const adapter = pick();
      if (!adapter.setArchived) throw new Error('当前服务不支持归档');
      return adapter.setArchived(code, archived, version);
    },
    createRoom: (session) => pick().createRoom(session),
    fetchRoom: (roomCode, options) => pick().fetchRoom(roomCode, options),
    pushEvents: (roomCode, events, options) => pick().pushEvents(roomCode, events, options),
    updateRoomMeta: (roomCode, meta, options) => pick().updateRoomMeta(roomCode, meta, options),
    subscribe: (roomCode, handlers) => pick().subscribe(roomCode, handlers),
    notifyLocalActivity: () => {
      pick().notifyLocalActivity?.();
    },
    triggerManualSync: async () => {
      await pick().triggerManualSync?.();
    }
  };
}
