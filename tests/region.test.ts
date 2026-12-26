import { afterEach, expect, it, vi } from 'vitest';
import { clearMemoryStorage, readStorage, writeStorage } from '@/shared/utils/storage';
import { getMemfireConfig, roomStorageKey } from '@/shared/utils/cloudConfig';

afterEach(() => {
  vi.unstubAllEnvs();
  clearMemoryStorage();
});

it('东京网页沿用历史账本副本，隔离旧座位、当前房和待补传队列', async () => {
  const url = 'https://pwsfzabmeaqdjbqapmri.supabase.co';
  vi.stubEnv('VITE_SUPABASE_URL', url);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_tokyo');
  writeStorage('playbox_cloud_config_v2', {
    memfireUrl: 'https://hqieuioodtuudbytihzw.supabase.co',
    memfireAnonKey: 'old',
  });
  expect(getMemfireConfig()).toEqual({ url, anonKey: 'sb_publishable_tokyo' });
  expect(roomStorageKey('party_undercover_v1')).not.toBe('party_undercover_v1');
  const old = [
    { id: 'a', syncMode: 'cloud', roomCode: 'ABCDEF', pendingEventIds: ['1'], metaDirty: true, events: [{ id: '1' }] },
    { id: 'b', syncMode: 'local' },
  ];
  writeStorage('playbox_score_sessions_v1', old);
  writeStorage('playbox_score_active_id_v1', 'a');
  const { loadScorebooks, scorebooksKey, activeScorebookKey } = await import('@/packages/scoreboard/scorebooks');
  expect(readStorage(activeScorebookKey, null)).toBeNull();
  expect(loadScorebooks()).toEqual([
    { ...old[0], syncMode: 'local', roomCode: null, pendingEventIds: [], metaDirty: false },
    old[1],
  ]);
  expect(readStorage('playbox_score_sessions_v1', [])).toEqual(old);
  writeStorage(scorebooksKey, []);
  expect(loadScorebooks()).toEqual([]);
});
