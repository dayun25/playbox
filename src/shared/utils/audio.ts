/**
 * 全局短音效与触觉震动反馈封装（兼容微信小程序 / 原生 Android APK / 手机浏览器 H5 & iOS Safari）
 */

import { getAndroidBridge } from './platform';

export type SoundName = 'countdown' | 'correct' | 'skip' | 'tick' | 'finish';
export type VibrateKind = 'correct' | 'skip' | 'finish' | 'gameOver' | 'tap';

function getAudioBase(): string {
  // #ifdef H5
  return './static/audio/';
  // #endif
  // #ifndef H5
  return '/static/audio/';
  // #endif
}

let skipVersion = '';
// #ifdef H5
skipVersion = '?v=2';
// #endif
const SOUND_FILES: Record<SoundName, string> = {
  countdown: `${getAudioBase()}countdown.wav`,
  correct: `${getAudioBase()}correct.wav`,
  skip: `${getAudioBase()}skip.wav${skipVersion}`,
  tick: `${getAudioBase()}tick.wav`,
  finish: `${getAudioBase()}finish.wav`
};

const pool: Partial<Record<SoundName, UniApp.InnerAudioContext>> = {};

// #ifdef H5
interface WebAudioWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

let webAudioCtx: AudioContext | null = null;
const webBufferCache: Partial<Record<SoundName, AudioBuffer>> = {};
const webBufferLoading: Partial<Record<SoundName, Promise<AudioBuffer | null>>> = {};
let webUnlockBound = false;

function getWebAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (webAudioCtx) return webAudioCtx;
  const w = window as WebAudioWindow;
  const Ctor = w.AudioContext || w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    webAudioCtx = new Ctor();
  } catch {
    webAudioCtx = null;
  }
  return webAudioCtx;
}

function loadWebSoundBuffer(name: SoundName): Promise<AudioBuffer | null> {
  if (webBufferCache[name]) return Promise.resolve(webBufferCache[name] || null);
  const existing = webBufferLoading[name];
  if (existing) return existing;

  const ctx = getWebAudioContext();
  if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

  const src = SOUND_FILES[name];
  const task = fetch(src)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => (buf ? ctx.decodeAudioData(buf.slice(0)) : null))
    .then((decoded) => {
      if (decoded) {
        webBufferCache[name] = decoded;
      }
      return decoded;
    })
    .catch(() => null);

  webBufferLoading[name] = task;
  return task;
}

function playWebAudioBuffer(name: SoundName): boolean {
  const ctx = getWebAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const buffer = webBufferCache[name];
  if (buffer) {
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      return true;
    } catch {
      return false;
    }
  }
  void loadWebSoundBuffer(name).then((decoded) => {
    if (!decoded || !webAudioCtx) return;
    try {
      const source = webAudioCtx.createBufferSource();
      source.buffer = decoded;
      source.connect(webAudioCtx.destination);
      source.start(0);
    } catch {
      // ignore
    }
  });
  return true;
}
// #endif

/**
 * 在用户首次点击手势里解锁 iOS Safari / 手机浏览器的 Web Audio 上下文，并预解码全部游戏短音效
 */
export function unlockAudioForWeb(): void {
  // #ifdef H5
  const ctx = getWebAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    // 播放 1 帧静音采样，确保 iOS Safari 彻底放行后续定时/体感触发的音效
    const silent = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = silent;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // ignore
  }
  (Object.keys(SOUND_FILES) as SoundName[]).forEach((name) => {
    void loadWebSoundBuffer(name);
  });
  // #endif
}

/**
 * 挂载一次性的全局首次触摸解锁器（仅 H5 生效）
 */
export function bindGlobalWebAudioUnlock(): void {
  // #ifdef H5
  if (webUnlockBound || typeof window === 'undefined') return;
  webUnlockBound = true;
  const onceUnlock = () => {
    unlockAudioForWeb();
    window.removeEventListener('touchstart', onceUnlock, true);
    window.removeEventListener('pointerdown', onceUnlock, true);
    window.removeEventListener('click', onceUnlock, true);
  };
  window.addEventListener('touchstart', onceUnlock, { capture: true, passive: true });
  window.addEventListener('pointerdown', onceUnlock, { capture: true, passive: true });
  window.addEventListener('click', onceUnlock, { capture: true, passive: true });
  // #endif
}

export function playSound(name: SoundName, enabled: boolean): void {
  if (!enabled) return;

  // #ifdef H5
  if (playWebAudioBuffer(name)) {
    return;
  }
  // #endif

  if (typeof uni === 'undefined' || typeof uni.createInnerAudioContext !== 'function') return;

  const src = SOUND_FILES[name];
  if (!src) return;

  try {
    let ctx = pool[name];
    if (!ctx) {
      ctx = uni.createInnerAudioContext();
      ctx.src = src;
      ctx.onError(() => {
        // 忽略模拟器音频解码差异，确保不打断交互
      });
      pool[name] = ctx;
    }
    ctx.stop();
    ctx.seek(0);
    ctx.play();
  } catch {
    // 静默降级
  }
}

export function destroySounds(): void {
  (Object.keys(pool) as SoundName[]).forEach((key) => {
    try {
      pool[key]?.destroy();
    } catch {
      // ignore
    }
    delete pool[key];
  });
}

export function triggerVibrate(kind: VibrateKind, enabled: boolean): void {
  if (!enabled) return;
  const android = getAndroidBridge();
  if (android && typeof android.vibrate === 'function') {
    try {
      android.vibrate(kind === 'gameOver' ? 'finish' : kind);
      return;
    } catch {
      // ignore
    }
  }

  // #ifdef H5
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      if (kind === 'gameOver') {
        navigator.vibrate([160, 90, 260]);
      } else if (kind === 'finish') {
        navigator.vibrate([45, 50, 75]);
      } else if (kind === 'correct') {
        navigator.vibrate(28);
      } else if (kind === 'skip') {
        navigator.vibrate(18);
      } else {
        navigator.vibrate(12);
      }
      return;
    } catch {
      // ignore
    }
  }
  // #endif

  if (typeof uni === 'undefined') return;
  try {
    if (kind === 'finish' || kind === 'gameOver') {
      if (typeof uni.vibrateLong === 'function') {
        uni.vibrateLong({ fail() {} });
      }
      return;
    }
    if (typeof uni.vibrateShort === 'function') {
      uni.vibrateShort({
        type: kind === 'correct' ? 'medium' : 'light',
        fail() {}
      } as UniApp.VibrateShortOptions);
    }
  } catch {
    // 静默降级
  }
}
