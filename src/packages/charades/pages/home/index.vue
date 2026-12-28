<template>
  <view class="home-shell landscape-viewport landscape-adaptive">
    <!-- 左侧固定控制面板 -->
    <view class="left-panel">
      <view class="brand-row">
        <view class="brand-left">
          <view class="brand-top-line">
            <view role="button" tabindex="0" class="back-hub" hover-class="ink-btn-hover" @tap="onBackHub">← 大厅</view>
            <text class="brand-title">比划词卡</text>
          </view>
        </view>
        <view role="button" tabindex="0" class="rule-mini" hover-class="ink-btn-hover" @tap="showRules = true">玩法</view>
      </view>

      <!-- 每局时长 -->
      <view class="cfg-block">
        <view class="cfg-head">
          <text class="cfg-label">每局时长</text>
          <text class="cfg-val">{{ durationLabel }}</text>
        </view>
        <view class="pill-grid-2">
          <view role="button" tabindex="0"
            v-for="item in PRESET_DURATIONS"
            :key="item.sec"
            class="chip-btn" :aria-pressed="!isCustomDuration && settings.duration === item.sec"
            :class="{ 'chip-on': !isCustomDuration && settings.duration === item.sec }"
            @tap="onSelectDuration(item.sec)"
          >
            {{ item.label }}{{ !isCustomDuration && settings.duration === item.sec ? ' ✓' : '' }}
          </view>
          <view role="button" tabindex="0"
            class="chip-btn"
            :class="{ 'chip-custom-on': isCustomDuration }"
            @tap="onOpenCustomDuration"
          >
            {{ isCustomDuration ? durationLabel : '自定义' }}
          </view>
        </view>
      </view>
    </view>

    <!-- 右侧词库选关墙 -->
    <scroll-view class="right-panel" scroll-y enhanced :show-scrollbar="false">
      <!-- 顶部随机大乱斗通栏（右侧留白避开微信胶囊） -->
      <view role="button" tabindex="0"
        class="mix-strip"
        hover-class="tile-hover"
        @tap="onStartDeck(mixDeck.id)"
      >
        <image class="rabbit" src="/static/charades-rabbit.svg" mode="aspectFit" aria-hidden="true" />
        <view class="mix-info">
          <text class="mix-title">{{ mixDeck.title }}</text>
          <text class="mix-sub">混合词库 · {{ mixDeck.words.length }} 词</text>
        </view>
        <view class="mix-go">开玩</view>
      </view>

      <!-- 2x2 四大融合分类卡片墙 -->
      <view class="deck-grid-2">
        <view role="button" tabindex="0"
          v-for="item in builtinDecks"
          :key="item.id"
          class="deck-tile"
          :style="{ backgroundColor: item.color }"
          hover-class="tile-hover"
          @tap="onStartDeck(item.id)"
        >
          <view class="deck-top">
            <text class="deck-emoji">{{ item.emoji }}</text>
            <text class="deck-count">{{ item.words.length }} 词</text>
          </view>
          <view class="deck-text">
            <text class="deck-title">{{ item.title }}</text>
            <text class="deck-meta">{{ item.subtitle }}</text>
          </view>
        </view>
      </view>

      <!-- 我的自定义词包快捷区 -->
      <block v-if="customDecks.length > 0">
        <view class="sub-head">
          <text class="sub-title">我的自定义词包</text>
          <text class="sub-tip">仅保存在本机</text>
        </view>
        <view class="deck-grid-2 custom-grid">
          <view role="button" tabindex="0"
            v-for="item in customDecks"
            :key="item.id"
            class="deck-tile"
            :style="{ backgroundColor: item.color }"
            hover-class="tile-hover"
            @tap="onStartDeck(item.id)"
          >
            <text class="deck-emoji">{{ item.emoji }}</text>
            <view class="deck-text">
              <text class="deck-title">{{ item.title }}</text>
              <text class="deck-meta">{{ item.words.length }} 词</text>
            </view>
          </view>
        </view>
      </block>
    </scroll-view>

    <!-- 自定义时长浮层（15秒 ~ 10分钟） -->
    <view v-if="showCustomDuration" class="modal-mask" @tap="showCustomDuration = false">
      <view class="ink-box dur-card" role="dialog" aria-label="自定义时长" aria-modal="true" @tap.stop>
        <view class="dur-head">
          <text class="dur-title">自定义每局时长</text>
          <text class="dur-range">15 秒到 10 分钟</text>
        </view>

        <view class="dur-stepper">
          <view role="button" tabindex="0" class="ink-btn step-btn" hover-class="ink-btn-hover" @tap="setDraftDuration(draftDuration - 15)">
            -15秒
          </view>
          <view class="dur-readout">
            <text class="dur-big tabular-nums">{{ draftTimerDisplay }}</text>
            <text class="dur-label-sub">{{ draftDurationLabel }}</text>
          </view>
          <view role="button" tabindex="0" class="ink-btn step-btn" hover-class="ink-btn-hover" @tap="setDraftDuration(draftDuration + 15)">
            +15秒
          </view>
        </view>

        <slider
          class="dur-slider"
          :min="15"
          :max="600"
          :step="15"
          :value="draftDuration"
          activeColor="#1A1A2E"
          backgroundColor="#E6E1D4"
          :block-size="22"
          block-color="#FFD233"
          @changing="onDurationSlider"
          @change="onDurationSlider"
        />

        <view class="quick-presets">
          <view role="button" tabindex="0"
            v-for="item in CUSTOM_QUICK_PRESETS"
            :key="item.sec"
            class="preset-pill"
            :class="{ 'preset-pill-on': draftDuration === item.sec }"
            @tap="setDraftDuration(item.sec)"
          >
            {{ item.label }}
          </view>
        </view>

        <view class="dur-actions">
          <view role="button" tabindex="0" class="ink-btn dur-btn-cancel" hover-class="ink-btn-hover" @tap="showCustomDuration = false">取消</view>
          <view role="button" tabindex="0" class="ink-btn ink-btn-primary dur-btn-ok" hover-class="ink-btn-hover" @tap="onConfirmCustomDuration">
            确定使用
          </view>
        </view>
      </view>
    </view>

    <!-- 玩法说明弹窗（横屏 3 列卡片） -->
    <view v-if="showRules" class="modal-mask" @tap="showRules = false">
      <view class="ink-box rules-card" role="dialog" aria-label="玩法" aria-modal="true" @tap.stop>
        <view class="rules-head">
          <text class="rules-title">比划词卡玩法</text>
          <view role="button" tabindex="0" class="ink-btn ink-btn-yellow rules-ok" hover-class="ink-btn-hover" @tap="showRules = false">
            知道了
          </view>
        </view>
        <view class="rules-grid">
          <view class="rule-col">
            <text class="step-num">1</text>
            <text class="step-h">只比划，不说话</text>
            <text class="step-p">猜词人把手机横举到额头，屏幕朝向队友。队友只能用动作和表情提示。</text>
          </view>
          <view class="rule-col">
            <text class="step-num">2</text>
            <text class="step-h">答对或跳过</text>
            <text class="step-p">点右半屏答对，左半屏跳过。体感模式下，{{ settings.invertTilt ? '仰头答对，低头跳过' : '低头答对，仰头跳过' }}，再回正。</text>
          </view>
          <view class="rule-col">
            <text class="step-num">3</text>
            <text class="step-h">复盘时可改判</text>
            <text class="step-p">点一下判错的词条即可改判，分数和连对记录会一起更新。</text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShareAppMessage, onShow } from '@dcloudio/uni-app';
import {
  clampDuration,
  DEFAULT_SETTINGS,
  getCustomDecks,
  getSettings,
  saveSettings,
  type CharadesSettings,
  type CustomDeck
} from '../../utils/storage';
import {
  formatDurationLabel,
  formatTimerDisplay,
  getBuiltinDecks,
  getDeckById,
  getMixAllDeck
} from '../../utils/deck';
import { playSound, triggerVibrate } from '@/shared/utils/audio';
import { lockScreenOrientation, safeNavigateBack } from '@/shared/utils/platform';

const PRESET_DURATIONS = [
  { sec: 60, label: '60秒' },
  { sec: 90, label: '90秒' },
  { sec: 120, label: '2分钟' }
];

const CUSTOM_QUICK_PRESETS = [
  { sec: 30, label: '30秒' },
  { sec: 180, label: '3分钟' },
  { sec: 300, label: '5分钟' },
  { sec: 480, label: '8分钟' },
  { sec: 600, label: '10分钟' }
];

const settings = ref<CharadesSettings>({ ...DEFAULT_SETTINGS });
const mixDeck = getMixAllDeck();
const builtinDecks = getBuiltinDecks();
const customDecks = ref<CustomDeck[]>([]);
const showRules = ref(false);
const showCustomDuration = ref(false);
const draftDuration = ref(300);

const isCustomDuration = computed(() => !PRESET_DURATIONS.some((item) => item.sec === settings.value.duration));
const durationLabel = computed(() => formatDurationLabel(settings.value.duration));
const draftTimerDisplay = computed(() => formatTimerDisplay(draftDuration.value));
const draftDurationLabel = computed(() => formatDurationLabel(draftDuration.value));

onShow(() => {
  lockScreenOrientation('landscape');
  settings.value = getSettings();
  customDecks.value = getCustomDecks();
});

function setDraftDuration(sec: number) {
  draftDuration.value = clampDuration(sec);
}

function onSelectDuration(sec: number) {
  settings.value = saveSettings({ duration: sec });
  triggerVibrate('tap', settings.value.vibrateEnabled);
}

function onOpenCustomDuration() {
  setDraftDuration(settings.value.duration);
  showCustomDuration.value = true;
}

function onDurationSlider(e: { detail: { value: number } }) {
  setDraftDuration(Number(e.detail.value));
}

function onConfirmCustomDuration() {
  settings.value = saveSettings({ duration: draftDuration.value });
  triggerVibrate('tap', settings.value.vibrateEnabled);
  showCustomDuration.value = false;
}

function onSelectMode(controlMode: 'tilt' | 'touch') {
  settings.value = saveSettings({ controlMode });
  triggerVibrate('tap', settings.value.vibrateEnabled);
}

function onToggleSound() {
  const next = !settings.value.soundEnabled;
  settings.value = saveSettings({ soundEnabled: next });
  if (next) {
    playSound('countdown', true);
  }
}

function onToggleVibrate() {
  const next = !settings.value.vibrateEnabled;
  settings.value = saveSettings({ vibrateEnabled: next });
  triggerVibrate('tap', next);
}

function onToggleInvert() {
  const next = !settings.value.invertTilt;
  settings.value = saveSettings({ invertTilt: next });
  uni.showToast({
    title: next ? '已反转前倾/后仰方向' : '已恢复默认体感方向',
    icon: 'none'
  });
}

function onStartDeck(deckId: string) {
  const deck = getDeckById(deckId);
  if (!deck || deck.words.length === 0) {
    uni.showToast({ title: '该词库暂无词条', icon: 'none' });
    return;
  }
  triggerVibrate('tap', settings.value.vibrateEnabled);
  uni.navigateTo({
    url: `/packages/charades/pages/game/index?deckId=${encodeURIComponent(deckId)}`
  });
}

function onOpenCustom() {
  uni.navigateTo({
    url: '/packages/charades/pages/custom/index'
  });
}

function onBackHub() {
  lockScreenOrientation('portrait');
  safeNavigateBack('/pages/hub/index', true);
}

onShareAppMessage(() => ({
  title: '聚会破冰神器「比划词卡」，手机举头顶来一局！',
  path: '/packages/charades/pages/home/index'
}));
</script>

<style scoped>
.home-shell {
  padding: max(10px, env(safe-area-inset-top)) calc(14px + env(safe-area-inset-right))
    calc(10px + env(safe-area-inset-bottom)) calc(14px + env(safe-area-inset-left));
  display: flex;
  gap: clamp(8px, 1.6vw, 16px);
  background-color: #FFFBF0;
}

.left-panel {
  width: clamp(204px, 30vw, 282px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  flex-shrink: 0;
  padding: 0 6px;
  overflow-y: auto;
}

.brand-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
}

.brand-left {
  display: flex;
  flex-direction: column;
}

.brand-top-line {
  display: flex;
  align-items: center;
  gap: 12px;
}

.back-hub {
  font-size: 14px;
  line-height: 44px;
  font-weight: 700;
}

.brand-title {
  font-size: 20px;
  font-weight: 900;
  line-height: 1.3;
  box-shadow: inset 0 -.3em #7cc4ff;
}

.rule-mini {
  font-size: 14px;
  font-weight: 700;
  line-height: 44px;
  min-width: 40px;
  text-align: right;
}

.cfg-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cfg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.cfg-label {
  font-size: 11px;
  font-weight: 800;
  color: #5C5E74;
}

.cfg-val {
  font-size: 11px;
  font-weight: 900;
  color: #1A1A2E;
}

.pill-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.chip-btn {
  background: white;
  border: 1px solid #9b998e;
  border-radius: 10px;
  line-height: 42px;
  font-size: 15px;
  font-weight: 700;
  text-align: center;
}

.chip-on, .chip-custom-on { background: #bce2ff; border: 2px solid var(--ink); line-height: 40px; }
.cfg-label, .cfg-val { font-size: 14px; }
.right-panel {
  flex: 1;
  height: 100%;
}

.mix-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 96px 4px 8px;
  background: var(--ink);
  border-radius: 15px;
  margin-bottom: 12px;
  color: white;
}

.mix-info {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.mix-title {
  font-size: 19px;
  font-weight: 800;
}

.mix-sub {
  font-size: 13px;
  color: #e6e5f4;
}

.mix-go {
  background: var(--accent-yellow);
  color: var(--ink);
  padding: 8px 14px;
  font-weight: 800;
  font-size: 15px;
  border-radius: 10px;
}

.deck-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  padding-bottom: 6px;
}

.deck-tile {
  min-height: clamp(98px, calc(50vh - 66px), 182px);
  gap: 6px;
  padding: clamp(10px, 2.6vh, 16px) clamp(12px, 1.8vw, 18px);
  border: 2px solid #1A1A2E;
  border-radius: 16px;
  box-shadow: 0 3px 0 #1A1A2E;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  transition: transform 0.08s ease, box-shadow 0.08s ease;
}

.tile-hover {
  transform: translateY(2px);
  box-shadow: 0 1px 0 #1A1A2E !important;
}

.deck-emoji {
  font-size: 24px;
  line-height: 1;
}

.deck-text {
  display: flex;
  flex-direction: column;
}

.deck-title {
  font-size: 14px;
  font-weight: 900;
  color: #1A1A2E;
}

.deck-meta {
  margin-top: 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.25;
}

.sub-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 12px 2px 8px;
}

.sub-title {
  font-size: 13px;
  font-weight: 900;
}

.sub-tip {
  font-size: 11px;
  color: #5C5E74;
  font-weight: 600;
}

.custom-grid {
  padding-bottom: 14px;
}

.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  background-color: rgba(26, 26, 46, 0.62);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.dur-card {
  width: 440px;
  max-width: 86vw;
  background-color: #FFFBF0;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dur-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.dur-title {
  font-size: 16px;
  font-weight: 900;
}

.dur-range {
  font-size: 11.5px;
  font-weight: 700;
  color: #5C5E74;
}

.dur-stepper {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
}

.step-btn {
  width: 72px;
  height: 36px;
  font-size: 12.5px;
}

.dur-readout {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 120px;
}

.dur-big {
  font-size: 32px;
  font-weight: 900;
  line-height: 1;
}

.dur-label-sub {
  margin-top: 2px;
  font-size: 11px;
  font-weight: 700;
  color: #5C5E74;
}

.dur-slider {
  margin: 2px 4px;
}

.quick-presets {
  display: flex;
  gap: 6px;
}

.preset-pill {
  flex: 1;
  border: 1.5px solid #1A1A2E;
  background-color: #FFFFFF;
  border-radius: 999px;
  padding: 5px 0;
  text-align: center;
  font-size: 11.5px;
  font-weight: 800;
}

.preset-pill-on {
  background-color: #FFD233;
}

.dur-actions {
  display: flex;
  gap: 10px;
  margin-top: 2px;
}

.dur-btn-cancel {
  flex: 1;
  height: 38px;
  font-size: 13px;
}

.dur-btn-ok {
  flex: 1.5;
  height: 38px;
  font-size: 13px;
}

.rules-card {
  width: 560px;
  max-width: 90vw;
  background-color: #FFFBF0;
  padding: 16px 20px;
}

.rules-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.rules-title {
  font-size: 16px;
  font-weight: 900;
}

.rules-ok {
  padding: 6px 18px;
  font-size: 12.5px;
}

.rules-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.rule-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
}

.step-num {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background-color: #FFD233;
  border: 2px solid #1A1A2E;
  font-size: 12px;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
}

.step-h {
  font-size: 13px;
  font-weight: 900;
}

.step-p {
  font-size: 11px;
  line-height: 1.45;
  color: #4B4D63;
}
/* #ifdef H5 */
.mix-strip {
  padding-right: 14px;
}

@media (orientation: portrait) {
  .home-shell {
    flex-direction: column;
    padding: calc(env(safe-area-inset-top) + 14px) 16px calc(env(safe-area-inset-bottom) + 24px);
    gap: 14px;
  }

  .left-panel {
    width: 100%;
    height: auto;
    padding: 0;
    gap: 12px;
    overflow: visible;
  }

  .right-panel {
    width: 100%;
    height: auto;
    flex: none;
  }

  .deck-tile {
    min-height: 118px;
    padding: 14px;
  }

  .rules-grid {
    grid-template-columns: 1fr;
  }
}
/* #endif */
.deck-top { display: flex; justify-content: space-between; align-items: center; }
.deck-count { font-size: 13px; font-weight: 600; }
.deck-title { font-size: 18px; }
.deck-meta { line-height: 1.45; }
.rabbit { width: 76px; height: 68px; }
.rules-card, .dur-card { box-sizing: border-box; max-height: 100%; overflow-y: auto; }
.rules-grid { gap: 14px; }
.step-h { font-size: 16px; }
.step-p { font-size: 14px; line-height: 1.6; }
.step-btn, .dur-actions .ink-btn, .rules-ok { min-height: 42px; font-size: 14px; }
.dur-btn-ok { background: var(--accent-yellow); color: var(--ink); }
.preset-pill { padding: 10px 0; border-radius: 9px; font-size: 13px; }
.dur-readout { min-width: 90px; }
.quick-presets { flex-wrap: wrap; }
@media (max-width: 480px) {
  .home-shell { max-width: 540px; margin: auto; }
  .deck-tile { min-height: 134px; gap: 12px; padding: 12px; }
  .mix-strip { gap: 8px; }
  .rabbit { width: 62px; }
  .rules-grid { gap: 4px; }
  .dur-card { max-width: 100%; padding: 16px 12px; }
  .dur-stepper { gap: 8px; }
  .preset-pill { font-size: 12px; }
}
@media (orientation: portrait) {
  .home-shell { max-width: 540px; margin: auto; }
}
@media (orientation: landscape) and (max-height: 365px) {
  .rabbit { height: 50px; width: 56px; }
  .deck-tile { min-height: 98px; padding: 8px 10px; gap: 4px; }
  .deck-emoji { font-size: 20px; }
  .deck-title { font-size: 16px; }
  .deck-meta { font-size: 12px; }
}
</style>
