/**
 * 跨端平台能力统一封装
 * 同时兼容：微信小程序 (MP-WEIXIN)、原生 Android APK 壳 (window.__DAYUN_ANDROID__)、
 * HBuilderX App (APP-PLUS)、以及手机/桌面浏览器 H5 & PWA。
 */

export type ScreenOrientationMode = 'portrait' | 'landscape';
export type AccelCallback = (res: { x: number; y: number; z: number }) => void;
export type MotionPermissionState = 'granted' | 'denied' | 'unsupported';

export interface DayunAndroidBridge {
  setOrientation: (mode: ScreenOrientationMode) => void;
  setKeepScreenOn: (enabled: boolean) => void;
  vibrate: (kind: string) => void;
  startAccelerometer: () => void;
  stopAccelerometer: () => void;
  shareText: (text: string) => void;
}

interface DayunWindow extends Window {
  __DAYUN_ANDROID__?: DayunAndroidBridge;
  __onDayunAccel?: (x: number, y: number, z: number) => void;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorStandaloneLike {
  standalone?: boolean;
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

interface DeviceMotionEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const GRAVITY_STD = 9.80665;

let wakeLockDesired = false;
let wakeLockSentinel: WakeLockSentinelLike | null = null;
let wakeLockVisibilityBound = false;

let webMotionGranted = false;
let webMotionListener: ((ev: DeviceMotionEvent) => void) | null = null;

export function getAndroidBridge(): DayunAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as DayunWindow).__DAYUN_ANDROID__;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export function isH5Browser(): boolean {
  // #ifdef H5
  return typeof window !== 'undefined' && !getAndroidBridge();
  // #endif
  // #ifndef H5
  return false;
  // #endif
}

export function isIOSBrowser(): boolean {
  if (!isH5Browser() || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ 桌面模式 UA
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
}

export function isAndroidBrowser(): boolean {
  if (!isH5Browser() || typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isStandalonePWA(): boolean {
  if (!isH5Browser()) return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
    if ((navigator as unknown as NavigatorStandaloneLike).standalone === true) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * 手机浏览器是否支持横屏（iOS Safari 不支持 screen.orientation.lock，需依赖 CSS 虚拟横屏或用户旋转手机）
 */
export function supportsNativeWebOrientationLock(): boolean {
  if (!isH5Browser() || isIOSBrowser()) return false;
  try {
    const orient = screen?.orientation as unknown as { lock?: (mode: string) => Promise<void> } | undefined;
    return typeof orient?.lock === 'function';
  } catch {
    return false;
  }
}

export function lockScreenOrientation(mode: ScreenOrientationMode): void {
  const android = getAndroidBridge();
  if (android && typeof android.setOrientation === 'function') {
    try {
      android.setOrientation(mode);
      return;
    } catch {
      // ignore
    }
  }

  // #ifdef APP-PLUS
  try {
    const target = mode === 'landscape' ? 'landscape-primary' : 'portrait-primary';
    if (typeof plus !== 'undefined' && plus.screen && typeof plus.screen.lockOrientation === 'function') {
      plus.screen.lockOrientation(target);
    }
  } catch {
    // ignore
  }
  // #endif

  // #ifdef H5
  if (isH5Browser()) {
    try {
      const orient = screen?.orientation as unknown as {
        lock?: (m: string) => Promise<void>;
        unlock?: () => void;
      } | undefined;
      if (mode === 'portrait') {
        orient?.unlock?.();
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          void document.exitFullscreen().catch(() => {});
        }
      } else if (typeof orient?.lock === 'function' && !isIOSBrowser()) {
        void orient.lock('landscape').catch(() => {
          // 未处于全屏或浏览器限制时静默降级，由 CSS 虚拟横屏接管
        });
      }
    } catch {
      // ignore
    }
  }
  // #endif
}

/**
 * 必须在用户点击手势回调内调用：尝试让 Android 手机浏览器进入全屏并锁定横屏
 */
export async function requestWebLandscape(): Promise<boolean> {
  if (!isH5Browser() || isIOSBrowser()) return false;
  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    if (!document.fullscreenElement) {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen().catch(() => {});
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen().catch(() => {});
      }
    }
    const orient = screen?.orientation as unknown as { lock?: (m: string) => Promise<void> } | undefined;
    if (typeof orient?.lock === 'function') {
      await orient.lock('landscape');
      return true;
    }
  } catch {
    // 部分手机浏览器不支持全屏锁横屏，静默交由 CSS 虚拟横屏
  }
  return false;
}

async function acquireWebWakeLock(): Promise<void> {
  if (!isH5Browser() || !wakeLockDesired) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  const nav = navigator as unknown as NavigatorStandaloneLike;
  if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;
  try {
    if (wakeLockSentinel && !wakeLockSentinel.released) return;
    const sentinel = await nav.wakeLock.request('screen');
    wakeLockSentinel = sentinel;
    sentinel.addEventListener?.('release', () => {
      if (wakeLockSentinel === sentinel) {
        wakeLockSentinel = null;
      }
    });
  } catch {
    // 低电量模式或不支持时静默忽略
  }
}

function releaseWebWakeLock(): void {
  if (!wakeLockSentinel) return;
  const current = wakeLockSentinel;
  wakeLockSentinel = null;
  try {
    void current.release().catch(() => {});
  } catch {
    // ignore
  }
}

export function setKeepScreenOnSafe(enabled: boolean): void {
  const android = getAndroidBridge();
  if (android && typeof android.setKeepScreenOn === 'function') {
    try {
      android.setKeepScreenOn(enabled);
      return;
    } catch {
      // ignore
    }
  }

  // #ifdef H5
  if (isH5Browser()) {
    wakeLockDesired = enabled;
    if (!wakeLockVisibilityBound && typeof document !== 'undefined') {
      wakeLockVisibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && wakeLockDesired) {
          void acquireWebWakeLock();
        }
      });
    }
    if (enabled) {
      void acquireWebWakeLock();
    } else {
      releaseWebWakeLock();
    }
    return;
  }
  // #endif

  if (typeof uni !== 'undefined' && typeof uni.setKeepScreenOn === 'function') {
    uni.setKeepScreenOn({ keepScreenOn: enabled, fail() {} });
  }
}

/**
 * iOS 13+ Safari 需要在点击手势里调用 DeviceMotionEvent.requestPermission() 才能读取体感加速度计
 */
export function needsMotionPermission(): boolean {
  if (!isH5Browser() || webMotionGranted) return false;
  if (typeof DeviceMotionEvent === 'undefined') return false;
  const dme = DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
  return typeof dme.requestPermission === 'function';
}

export async function requestMotionPermission(): Promise<MotionPermissionState> {
  if (!isH5Browser()) return 'granted';
  if (typeof DeviceMotionEvent === 'undefined') return 'unsupported';
  const dme = DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
  if (typeof dme.requestPermission !== 'function') {
    webMotionGranted = true;
    return 'granted';
  }
  if (webMotionGranted) return 'granted';
  try {
    const res = await dme.requestPermission();
    if (res === 'granted') {
      webMotionGranted = true;
      return 'granted';
    }
    return 'denied';
  } catch {
    return 'denied';
  }
}

export function startAccelerometerSafe(handler: AccelCallback): boolean {
  const android = getAndroidBridge();
  if (android && typeof android.startAccelerometer === 'function') {
    try {
      (window as DayunWindow).__onDayunAccel = (x: number, y: number, z: number) => {
        handler({ x, y, z });
      };
      android.startAccelerometer();
      return true;
    } catch {
      return false;
    }
  }

  // #ifdef H5
  if (isH5Browser()) {
    if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') {
      return false;
    }
    // iOS 13+ 尚未取得权限时先不挂载，等待用户在手势中授权后重新启动
    if (needsMotionPermission()) {
      return false;
    }
    if (webMotionListener) {
      window.removeEventListener('devicemotion', webMotionListener);
      webMotionListener = null;
    }
    const ios = isIOSBrowser();
    let lastEmit = 0;
    webMotionListener = (ev: DeviceMotionEvent) => {
      const acc = ev.accelerationIncludingGravity;
      if (!acc || acc.z === null || acc.z === undefined) return;
      const now = Date.now();
      if (now - lastEmit < 16) return;
      lastEmit = now;

      const rawX = acc.x ?? 0;
      const rawY = acc.y ?? 0;
      const rawZ = acc.z;

      // 统一到微信小程序约定：竖直正对队友 z≈0，前倾（屏幕朝地）z≈+1（答对），后仰（屏幕朝天）z≈-1（跳过）
      // iOS Safari 的 accelerationIncludingGravity 符号与 W3C/Android 相反
      const sign = ios ? 1 : -1;
      const gx = (rawX / GRAVITY_STD) * sign;
      const gy = (rawY / GRAVITY_STD) * sign;
      const gz = (rawZ / GRAVITY_STD) * sign;
      handler({ x: gx, y: gy, z: gz });
    };
    window.addEventListener('devicemotion', webMotionListener, { passive: true });
    return true;
  }
  // #endif

  if (typeof uni !== 'undefined' && typeof uni.startAccelerometer === 'function') {
    uni.onAccelerometerChange(handler);
    uni.startAccelerometer({
      interval: 'game',
      fail() {
        // 模拟器或无传感器设备保持触屏可用
      }
    });
    return true;
  }
  return false;
}

export function stopAccelerometerSafe(handler: AccelCallback | null): void {
  const android = getAndroidBridge();
  if (android && typeof android.stopAccelerometer === 'function') {
    try {
      android.stopAccelerometer();
      (window as DayunWindow).__onDayunAccel = undefined;
    } catch {
      // ignore
    }
    return;
  }

  // #ifdef H5
  if (isH5Browser()) {
    if (webMotionListener && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', webMotionListener);
      webMotionListener = null;
    }
    return;
  }
  // #endif

  if (handler) {
    try {
      // #ifdef MP-WEIXIN
      const w =
        typeof wx !== 'undefined'
          ? (wx as unknown as { offAccelerometerChange?: (cb: unknown) => void })
          : null;
      if (w && typeof w.offAccelerometerChange === 'function') {
        w.offAccelerometerChange(handler);
      }
      // #endif
      // #ifndef MP-WEIXIN
      const u = uni as unknown as { offAccelerometerChange?: (cb: unknown) => void };
      if (typeof u.offAccelerometerChange === 'function') {
        u.offAccelerometerChange(handler);
      }
      // #endif
    } catch {
      // ignore
    }
  }

  if (typeof uni !== 'undefined' && typeof uni.stopAccelerometer === 'function') {
    uni.stopAccelerometer({ fail() {} });
  }
}

export function shareTextNative(payload: { title?: string; summary: string; url?: string }): void {
  const text = payload.summary.trim();
  if (!text) return;

  const android = getAndroidBridge();
  if (android && typeof android.shareText === 'function') {
    try {
      android.shareText(text);
      return;
    } catch {
      // fallback to clipboard
    }
  }

  const fallbackCopy = () => {
    const data = payload.url ? [text, payload.url].join('\n') : text;
    const title = payload.url ? '已复制分享链接和说明' : '已复制，可直接发给好友';
    // #ifdef H5
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard
        .writeText(data)
        .then(() => {
          uni.showToast({ title, icon: 'none' });
        })
        .catch(() => {
          uni.setClipboardData({
            data,
            success() {
              uni.showToast({ title, icon: 'none' });
            }
          });
        });
      return;
    }
    // #endif

    uni.setClipboardData({
      data,
      success() {
        uni.showToast({ title, icon: 'none' });
      }
    });
  };

  // #ifdef H5
  if (isH5Browser() && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const shareUrl = payload.url || (typeof window !== 'undefined' ? window.location.href.split('#')[0] : undefined);
    void navigator
      .share({
        title: payload.title || '大云的百宝箱',
        text,
        url: shareUrl
      })
      .catch((err: unknown) => {
        const name = (err as { name?: string })?.name;
        if (name !== 'AbortError') {
          fallbackCopy();
        }
      });
    return;
  }
  // #endif

  // #ifdef APP-PLUS
  if (typeof uni.shareWithSystem === 'function') {
    uni.shareWithSystem({
      type: 'text',
      summary: text,
      fail: fallbackCopy
    });
    return;
  }
  // #endif

  fallbackCopy();
}

/**
 * 跨端安全返回：
 * 解决 H5 浏览器在页面刷新、分享链接直达或历史栈异常时 uni.navigateBack() 静默失效卡死的问题。
 */
export function safeNavigateBack(fallbackUrl: string, useReLaunch = false): void {
  const goFallback = () => {
    if (useReLaunch) {
      uni.reLaunch({ url: fallbackUrl });
    } else {
      uni.redirectTo({
        url: fallbackUrl,
        fail: () => uni.reLaunch({ url: fallbackUrl })
      });
    }
  };

  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  if (pages.length <= 1) {
    goFallback();
    return;
  }

  // #ifdef H5
  const beforeHref = typeof window !== 'undefined' ? window.location.href : '';
  uni.navigateBack({
    delta: 1,
    fail: goFallback
  });
  if (beforeHref) {
    setTimeout(() => {
      if (typeof window !== 'undefined' && window.location.href === beforeHref) {
        goFallback();
      }
    }, 280);
  }
  return;
  // #endif

  // #ifndef H5
  uni.navigateBack({
    delta: 1,
    fail: goFallback
  });
  // #endif
}
