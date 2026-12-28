import { defineStore } from 'pinia';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import { getOrCreateClientId } from '@/shared/utils/id';
import { normalizeNickname } from '@/shared/utils/nickname';
import {
  generateRandomWebProfile,
  randomPresetAvatarUri,
  randomPresetNickname
} from '@/shared/utils/avatars';

const APP_PREFS_KEY = 'playbox_app_prefs_v1';

export interface AppPreferences {
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  nickname: string;
  avatarUrl: string;
}

const DEFAULT_PREFS: AppPreferences = {
  soundEnabled: true,
  vibrateEnabled: true,
  nickname: '我',
  avatarUrl: ''
};

export const useAppStore = defineStore('app', {
  state: () => {
    const saved = readStorage<Partial<AppPreferences>>(APP_PREFS_KEY, {});
    let nickname = normalizeNickname(saved.nickname || '') || DEFAULT_PREFS.nickname;
    let avatarUrl = saved.avatarUrl || DEFAULT_PREFS.avatarUrl;
    let shouldPersistInitial = false;

    // 网页版 / H5 首次访问自动生成随机昵称与随机萌趣头像并持久化
    // #ifdef H5
    if (nickname === '我') {
      nickname = randomPresetNickname();
      shouldPersistInitial = true;
    }
    if (!saved.avatarUrl) {
      avatarUrl = randomPresetAvatarUri();
      shouldPersistInitial = true;
    }
    // #endif

    const soundEnabled = saved.soundEnabled ?? DEFAULT_PREFS.soundEnabled;
    const vibrateEnabled = saved.vibrateEnabled ?? DEFAULT_PREFS.vibrateEnabled;

    if (shouldPersistInitial) {
      writeStorage<AppPreferences>(APP_PREFS_KEY, {
        soundEnabled,
        vibrateEnabled,
        nickname,
        avatarUrl
      });
    }

    return {
      clientId: getOrCreateClientId(),
      soundEnabled,
      vibrateEnabled,
      nickname,
      avatarUrl
    };
  },
  getters: {
    hasWechatProfile(state): boolean {
      return Boolean(state.avatarUrl || (state.nickname && state.nickname !== '我'));
    }
  },
  actions: {
    persist() {
      writeStorage<AppPreferences>(APP_PREFS_KEY, {
        soundEnabled: this.soundEnabled,
        vibrateEnabled: this.vibrateEnabled,
        nickname: this.nickname,
        avatarUrl: this.avatarUrl
      });
    },
    setSoundEnabled(enabled: boolean) {
      this.soundEnabled = enabled;
      this.persist();
    },
    setVibrateEnabled(enabled: boolean) {
      this.vibrateEnabled = enabled;
      this.persist();
    },
    setNickname(name: string) {
      const clean = normalizeNickname(name);
      if (!clean) return;
      this.nickname = clean;
      this.persist();
    },
    setAvatarUrl(url: string) {
      this.avatarUrl = (url || '').trim();
      this.persist();
    },
    setProfile(patch: { nickname?: string; avatarUrl?: string }) {
      if (patch.nickname !== undefined) {
        const clean = normalizeNickname(patch.nickname);
        if (clean) this.nickname = clean;
      }
      if (patch.avatarUrl !== undefined) {
        this.avatarUrl = patch.avatarUrl.trim();
      }
      this.persist();
    },
    rerollRandomProfile(): { nickname: string; avatarUrl: string } {
      const next = generateRandomWebProfile({
        nickname: this.nickname,
        avatarUrl: this.avatarUrl
      });
      this.nickname = next.nickname;
      this.avatarUrl = next.avatarUrl;
      this.persist();
      return next;
    }
  }
});
