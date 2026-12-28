<template>
  <view class="vs-shell landscape-viewport landscape-force">
    <!-- 顶部悬浮控制条 -->
    <view class="vs-hud">
      <view role="button" tabindex="0" class="hud-chip" hover-class="ink-btn-hover" @tap="onBack">← 返回</view>
      <view class="hud-center">
        <view role="button" tabindex="0" class="hud-chip" hover-class="ink-btn-hover" @tap="swapped = !swapped">换边</view>
        <view role="button" tabindex="0" class="hud-chip hud-danger" hover-class="ink-btn-hover" @tap="onReset">清零</view>
        <!-- #ifdef H5 -->
        <view role="button" tabindex="0" v-if="canRequestFullscreen" class="hud-chip" hover-class="ink-btn-hover" @tap="onRequestFullscreen">
          全屏
        </view>
        <!-- #endif -->
      </view>
      <view class="hud-spacer"></view>
    </view>

    <!-- 左右两大翻牌计分区 -->
    <view class="vs-split">
      <view
        v-for="item in displayPair"
        :key="item.player.id"
        class="vs-side"
        :role="item.player.id === myPlayerId ? 'group' : 'button'"
        :tabindex="item.player.id === myPlayerId ? -1 : 0"
        :style="{ backgroundColor: item.player.color }"
        @tap="onGive(item.player.id, 1)"
      >
        <view class="side-name-pill">
          <image
            v-if="item.player.avatarUrl"
            class="vs-avatar"
            :src="item.player.avatarUrl"
            mode="aspectFill"
          />
          <text v-if="item.isLeader" class="leader">领先</text>
          <text>{{ item.player.name }}</text>
          <text v-if="item.player.id === myPlayerId" class="vs-self-tag">我</text>
        </view>

        <text class="side-score tabular-nums" :style="{ fontSize: scoreSize }">
          {{ formatScoreNumber(item.score) }}
        </text>

        <view class="side-bottom" @tap.stop>
          <text v-if="item.player.id === myPlayerId" class="side-hint">我的分数</text>
          <view
            v-if="item.player.id !== myPlayerId"
            class="side-btn side-btn-plus"
            hover-class="ink-btn-hover"
            @tap="onGive(item.player.id, 1)"
          >
            给对方 1 分
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { useAppStore } from '@/shared/stores/app';
import { triggerVibrate } from '@/shared/utils/audio';
import {
  lockScreenOrientation,
  requestWebLandscape,
  safeNavigateBack,
  setKeepScreenOnSafe,
  supportsNativeWebOrientationLock
} from '@/shared/utils/platform';
import { formatScoreNumber } from '../../engine';
import { resolveCurrentPlayerId, useScoreboardStore } from '../../store';

const appStore = useAppStore();
const store = useScoreboardStore();
const swapped = ref(false);
const canRequestFullscreen = ref(supportsNativeWebOrientationLock());

const board = computed(() => store.activeBoard);
const myPlayerId = computed(() => resolveCurrentPlayerId(store.activeSession, appStore.clientId));
const myPlayer = computed(() => {
  if (!myPlayerId.value || !store.activeSession) return null;
  return store.activeSession.players.find((p) => p.id === myPlayerId.value && p.active) || null;
});
const displayPair = computed(() => {
  const list = (board.value?.standings || []).slice(0, 2);
  return swapped.value ? list.slice().reverse() : list;
});

// Both sides share one size, including when only one score has a minus sign.
const scoreSize = computed(() => {
  const digits = Math.max(2, ...displayPair.value.map(item => formatScoreNumber(item.score).length));
  return `min(calc(32 * var(--ls-h)), calc(${65 / digits} * var(--ls-w)))`;
});

onLoad(() => {
  setKeepScreenOnSafe(true);
  store.connectLiveSync();
});

onHide(() => store.disconnectLiveSync());

onShow(() => {
  store.connectLiveSync();
  lockScreenOrientation('landscape');
});

onUnload(() => {
  lockScreenOrientation('portrait');
  setKeepScreenOnSafe(false);
});

function onGive(targetPlayerId: string, amount: number) {
  const fromId = myPlayerId.value;
  if (!fromId || fromId === targetPlayerId) return;
  store.giveScore(fromId, targetPlayerId, amount, myPlayer.value?.name || appStore.nickname);
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function onUndo() {
  const id = board.value?.lastUndoableEventId;
  if (!id) return;
  store.undoEvent(id, appStore.nickname);
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function onReset() {
  uni.showModal({
    title: '清零比分',
    content: '确认把双方比分清零吗？可在计分板流水中撤销。',
    confirmColor: '#BE123C',
    success(res) {
      if (res.confirm) {
        store.resetRound(appStore.nickname);
        triggerVibrate('finish', appStore.vibrateEnabled);
      }
    }
  });
}

function onRequestFullscreen() {
  void requestWebLandscape();
}

function onBack() {
  lockScreenOrientation('portrait');
  safeNavigateBack('/packages/scoreboard/pages/board/index');
}
</script>

<style scoped>
.vs-shell {
  position: relative;
  background-color: #1A1A2E;
}

.vs-hud {
  position: absolute;
  top: max(12px, var(--sa-top));
  left: calc(16px + var(--sa-left));
  right: calc(16px + var(--sa-right));
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
}

.hud-center {
  display: flex;
  gap: 8px;
  pointer-events: auto;
}

.hud-spacer {
  width: 90px;
}

.hud-chip {
  pointer-events: auto;
  padding: 0 14px;
  border-radius: 10px;
  background: var(--bg-paper);
  line-height: 42px;
  font-size: 14px;
  font-weight: 800;
}

.hud-danger {
  background-color: #FFE4E6;
  color: #BE123C;
}

.hud-disabled {
  opacity: 0.45;
}

.vs-split {
  width: 100%;
  height: 100%;
  display: flex;
  gap: 4px;
  background-color: #1A1A2E;
}

.vs-side {
  flex: 1;
  height: 100%;
  min-width: 0;
  padding: calc(var(--sa-top) + 64px) 12px calc(var(--sa-bottom) + 16px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
}

.side-name-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 800;
  min-height: 40px;
}

.vs-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
}

.vs-self-tag {
  background-color: #1A1A2E;
  color: #FFD233;
  font-size: 11px;
  font-weight: 900;
  padding: 1px 6px;
  border-radius: 999px;
}

.side-score {
  font-size: clamp(72px, calc(34 * var(--ls-h)), 148px);
  font-weight: 900;
  line-height: 1;
  color: #1A1A2E;
}

.side-bottom {
  width: 100%;
  min-height: 44px;
  max-width: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
}

.side-btn {
  width: 148px;
  height: 44px;
  border-radius: 14px;
  border: 2px solid #1A1A2E;
  box-shadow: 0 3px 0 #1A1A2E;
  background-color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 17px;
  font-weight: 900;
}

.side-btn-plus {
  background-color: #1A1A2E;
  color: #FFD233;
}

.side-hint {
  font-size: 12px;
  font-weight: 800;
  color: rgba(26, 26, 46, 0.7);
}
.leader { font-size: 13px; }
.side-hint { font-size: 15px; color: var(--ink); }
.side-name-pill { text-align: center; overflow-wrap: anywhere; }
.side-score { font-family: Arial, sans-serif; }
@media (max-height: 360px), (max-width: 360px) {
  .side-name-pill { font-size: 16px; }
  .hud-chip { padding: 0 10px; }
}
</style>
