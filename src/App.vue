<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app';
import { bindGlobalWebAudioUnlock } from '@/shared/utils/audio';
import { isH5Browser, isStandalonePWA, lockScreenOrientation } from '@/shared/utils/platform';
// #ifdef H5
import { bindWebControls } from '@/shared/utils/webControls';
// #endif

onLaunch(() => {
  // App 端默认以竖屏大厅启动
  lockScreenOrientation('portrait');

  // #ifdef H5
  bindGlobalWebAudioUnlock();
  if (typeof document !== 'undefined' && isH5Browser()) {
    bindWebControls();
    document.documentElement.classList.add('is-h5-browser');
    if (isStandalonePWA()) {
      document.documentElement.classList.add('is-pwa-standalone');
    }
  }
  if (
    isH5Browser() &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof window !== 'undefined' &&
    (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
  ) {
    const registerSw = () => {
      void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
        // 离线缓存注册失败不影响主功能
      });
    };
    if (typeof document !== 'undefined' && document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
    }
  }
  // #endif

  // #ifdef MP-WEIXIN
  // 允许在静音开关开启时依然能播放游戏提示音效
  if (typeof wx !== 'undefined' && typeof wx.setInnerAudioOption === 'function') {
    wx.setInnerAudioOption({
      obeyMuteSwitch: false,
      fail() {
        // 低版本基础库或模拟器静默降级
      }
    });
  }
  // #endif
});
</script>

<style>
@import './shared/styles/tokens.css';
</style>
