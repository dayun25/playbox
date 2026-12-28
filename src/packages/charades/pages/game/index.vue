<template>
  <view
    class="game-root landscape-viewport landscape-force"
    :class="[`phase-${phase}`, feedbackType ? `feedback-${feedbackType}` : '']"
  >
    <!-- 阶段 1：横屏举头顶准备态 -->
    <view v-if="phase === 'ready'" class="ready-stage" @tap="onStartCountdown">
      <view class="ready-top">
        <view role="button" tabindex="0" class="ghost-btn" @tap.stop="onExitGame">← 返回</view>
        <view class="deck-pill">{{ deckTitle }} · {{ durationLabel }}</view>
        <!-- #ifdef H5 -->
        <view role="button" tabindex="0" v-if="canRequestFullscreen" class="ghost-btn" @tap.stop="onRequestWebLandscape">
          全屏
        </view>
        <!-- #endif -->
      </view>

      <view class="ready-center">
        <image src="/static/charades-rabbit.svg" class="ready-rabbit" mode="aspectFit" aria-hidden="true" />
        <text class="ready-title">横举手机，屏幕朝向队友</text>
        <text class="ready-sub">队友只比划，不说话。{{ controlMode === 'tilt'
          ? (settings.invertTilt ? '仰头答对，低头跳过。' : '低头答对，仰头跳过。')
          : '点左侧跳过，点右侧答对。' }}</text>
        <view
          v-if="controlMode === 'tilt'"
          class="upright-pill"
          :class="{ 'upright-ok': !needMotionAuth && isUpright }"
        >
          {{
            needMotionAuth
              ? '开始时会请求体感权限，也可直接点屏'
              : isUpright
                ? '手机已摆正，可以开始'
                : '手机放在额头前，保持竖直'
          }}
        </view>
        <view role="button" tabindex="0" class="start-cta">轻点开始 · 倒计时 3 秒</view>
      </view>
    </view>

    <!-- 阶段 2：3-2-1 倒计时态 -->
    <view v-else-if="phase === 'countdown'" class="countdown-stage">
      <text class="countdown-tip">准备好，马上出题！</text>
      <text class="countdown-num tabular-nums">{{ countdownValue }}</text>
      <text class="countdown-deck">{{ deckTitle }}</text>
    </view>

    <!-- 阶段 3：游戏中 & 反馈遮罩 -->
    <view v-else class="play-stage">
      <view v-if="!feedbackType && phase === 'playing'" class="touch-layer">
        <view role="button" tabindex="0" class="touch-half touch-left" aria-label="跳过" @tap="onTouchSkip"></view>
        <view role="button" tabindex="0" class="touch-half touch-right" aria-label="答对" @tap="onTouchCorrect"></view>
      </view>

      <view class="hud-top">
        <view class="hud-left">
          <view role="button" tabindex="0" class="pause-chip" @tap.stop="onPause">暂停</view>
          <view class="score-chip">{{ deckTitle }} · 答对 {{ correctCount }}</view>
        </view>
        <view class="timer-pill tabular-nums" :class="{ 'timer-urgent': timeLeft <= 10 }">
          {{ timeDisplay }}
        </view>
        <view class="hud-spacer"></view>
      </view>

      <view class="word-stage">
        <block v-if="feedbackType === 'correct'">
          <text class="feedback-big">答对！</text>
          <text class="feedback-sub">{{ waitingReturn ? '请将手机回正出下一题' : '+1 分' }}</text>
        </block>
        <block v-else-if="feedbackType === 'skip'">
          <text class="feedback-big">跳过</text>
          <text class="feedback-sub">{{ waitingReturn ? '请将手机回正出下一题' : '马上切下一题' }}</text>
        </block>
        <block v-else>
          <text
            class="word-main"
            :style="{ fontSize: `min(calc(${wordFontSizeVh} * var(--ls-h)), calc(${wordFontSizeVw} * var(--ls-w)))` }"
          >
            {{ currentWord }}
          </text>
        </block>
      </view>

      <view class="hud-bottom">
        <text class="bottom-hint">◀ 点左侧跳过</text>
        <text class="bottom-status">
          {{
            controlMode === 'tilt'
              ? waitingReturn
                ? '请回正手机…'
                : settings.invertTilt ? '后仰答对 · 前倾跳过' : '前倾答对 · 后仰跳过'
              : '纯触屏模式'
          }}
        </text>
        <text class="bottom-hint">点右侧答对 ▶</text>
      </view>

      <!-- 暂停遮罩弹窗 -->
      <view v-if="phase === 'paused'" class="pause-mask" @tap.stop>
        <view class="pause-card" role="dialog" aria-modal="true" aria-label="游戏暂停">
          <text class="pause-title">游戏已暂停</text>
          <text class="pause-meta">剩余 {{ timeDisplay }} · 已答对 {{ correctCount }} 题</text>
          <view class="pause-btns">
            <view role="button" tabindex="0" class="p-btn p-btn-green" @tap="onResume">继续游戏</view>
            <view role="button" tabindex="0" class="p-btn p-btn-yellow" @tap="onRestart">重开本局</view>
            <view role="button" tabindex="0" class="p-btn p-btn-light" @tap="onFinishEarly">结束结算</view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { DEFAULT_SETTINGS, getSettings, type CharadesSettings } from '../../utils/storage';
import {
  createRoundSampler,
  DEFAULT_COOLDOWN_ROUNDS,
  formatDurationLabel,
  formatTimerDisplay,
  getDeckById,
  getWordFontSizeVh,
  type RoundSampler
} from '../../utils/deck';
import { createTiltDetector, STATES, type TiltDetector } from '../../utils/motion';
import { useCharadesStore, type CharadesRecord } from '../../store';
import { playSound, triggerVibrate, unlockAudioForWeb } from '@/shared/utils/audio';
import {
  lockScreenOrientation,
  needsMotionPermission,
  requestMotionPermission,
  requestWebLandscape,
  safeNavigateBack,
  setKeepScreenOnSafe,
  startAccelerometerSafe,
  stopAccelerometerSafe,
  supportsNativeWebOrientationLock
} from '@/shared/utils/platform';

const FEEDBACK_MS = 750;
const charadesStore = useCharadesStore();

const deckId = ref('');
const deckTitle = ref('');
const duration = ref(90);
const durationLabel = ref('1分30秒');
const controlMode = ref<'tilt' | 'touch'>('tilt');
const phase = ref<'ready' | 'countdown' | 'playing' | 'paused'>('ready');
const countdownValue = ref(3);
const timeLeft = ref(90);
const timeDisplay = ref('01:30');
const currentWord = ref('');
const wordFontSizeVh = ref(22);
const wordFontSizeVw = ref(16);
const correctCount = ref(0);
const feedbackType = ref<'' | 'correct' | 'skip'>('');
const waitingReturn = ref(false);
const isUpright = ref(true);
const needMotionAuth = ref(needsMotionPermission());
const canRequestFullscreen = ref(supportsNativeWebOrientationLock());

let deckWords: string[] = [];
let roundSampler: RoundSampler | null = null;
let records: CharadesRecord[] = [];
let settings: CharadesSettings = { ...DEFAULT_SETTINGS };
let detector: TiltDetector | null = null;
let countdownTimer: ReturnType<typeof setInterval> | null = null;
let roundTimer: ReturnType<typeof setInterval> | null = null;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
let accelHandler: ((res: { x: number; y: number; z: number }) => void) | null = null;
let accelRunning = false;
let pendingNextAfterReturn = false;

function clearAllTimers() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (roundTimer) {
    clearInterval(roundTimer);
    roundTimer = null;
  }
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
}

function startAccelerometer() {
  if (settings.controlMode !== 'tilt' || accelRunning) return;

  accelHandler = (res) => {
    if (!detector) return;
    const out = detector.feed(res.z, Date.now());

    if (phase.value === 'ready') {
      if (out.isUpright !== isUpright.value) {
        isUpright.value = out.isUpright;
      }
      return;
    }

    if (phase.value !== 'playing') return;

    if (pendingNextAfterReturn && out.state === STATES.READY) {
      pendingNextAfterReturn = false;
      advanceToNextWord();
      return;
    }

    if (out.event === 'correct') {
      handleAnswer(true, true);
    } else if (out.event === 'skip') {
      handleAnswer(false, true);
    }
  };

  accelRunning = startAccelerometerSafe(accelHandler);
}

function stopAccelerometer() {
  stopAccelerometerSafe(accelHandler);
  accelRunning = false;
}

function drawAndShowWord() {
  if (!roundSampler) {
    roundSampler = createRoundSampler(deckId.value, {
      words: deckWords,
      cooldownRounds: DEFAULT_COOLDOWN_ROUNDS
    });
  }
  const picked = roundSampler.drawNext();
  const len = Math.max(2, (picked.word || '').length);
  currentWord.value = picked.word;
  wordFontSizeVh.value = getWordFontSizeVh(picked.word);
  wordFontSizeVw.value = Math.min(20, Math.floor(78 / len));
  feedbackType.value = '';
  waitingReturn.value = false;
}

function advanceToNextWord() {
  if (phase.value !== 'playing') return;
  drawAndShowWord();
}

function startRoundTimer() {
  if (roundTimer) clearInterval(roundTimer);
  roundTimer = setInterval(() => {
    if (phase.value !== 'playing') return;
    const nextTime = timeLeft.value - 1;
    if (nextTime <= 0) {
      timeLeft.value = 0;
      timeDisplay.value = '0s';
      finishRound();
      return;
    }
    timeLeft.value = nextTime;
    timeDisplay.value = formatTimerDisplay(nextTime);
    if (nextTime <= 10) {
      playSound('tick', settings.soundEnabled);
    }
  }, 1000);
}

function beginRound() {
  records = [];
  pendingNextAfterReturn = false;
  detector?.reset(false);
  roundSampler = createRoundSampler(deckId.value, {
    words: deckWords,
    cooldownRounds: DEFAULT_COOLDOWN_ROUNDS
  });
  phase.value = 'playing';
  timeLeft.value = settings.duration;
  timeDisplay.value = formatTimerDisplay(settings.duration);
  correctCount.value = 0;
  feedbackType.value = '';
  waitingReturn.value = false;
  drawAndShowWord();
  startRoundTimer();
}

async function onRequestWebLandscape() {
  unlockAudioForWeb();
  await requestWebLandscape();
}

async function onStartCountdown() {
  if (phase.value !== 'ready') return;

  // 在用户点击手势内同步解锁 Web Audio、申请屏幕常亮、尝试 Android 浏览器全屏横屏与 iOS 体感授权
  unlockAudioForWeb();
  setKeepScreenOnSafe(true);
  void requestWebLandscape();

  if (settings.controlMode === 'tilt' && needsMotionPermission()) {
    const perm = await requestMotionPermission();
    needMotionAuth.value = needsMotionPermission();
    if (perm === 'granted') {
      startAccelerometer();
    } else if (perm === 'denied') {
      uni.showToast({ title: '未开启体感权限，可直接点左右半屏判定', icon: 'none' });
    }
  }

  if (phase.value !== 'ready') return;
  clearAllTimers();
  phase.value = 'countdown';
  countdownValue.value = 3;
  playSound('countdown', settings.soundEnabled);
  triggerVibrate('tap', settings.vibrateEnabled);

  let left = 3;
  countdownTimer = setInterval(() => {
    left -= 1;
    if (left > 0) {
      countdownValue.value = left;
      playSound('countdown', settings.soundEnabled);
      triggerVibrate('tap', settings.vibrateEnabled);
    } else {
      if (countdownTimer) clearInterval(countdownTimer);
      countdownTimer = null;
      beginRound();
    }
  }, 900);
}

function handleAnswer(isCorrect: boolean, fromTilt: boolean) {
  if (phase.value !== 'playing' || feedbackType.value) return;

  if (currentWord.value) {
    records.push({ word: currentWord.value, correct: isCorrect });
  }

  if (!fromTilt && detector) {
    detector.lockForFeedback(Date.now());
  }

  playSound(isCorrect ? 'correct' : 'skip', settings.soundEnabled);
  triggerVibrate(isCorrect ? 'correct' : 'skip', settings.vibrateEnabled);

  if (isCorrect) {
    correctCount.value += 1;
  }
  feedbackType.value = isCorrect ? 'correct' : 'skip';
  waitingReturn.value = false;

  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    feedbackTimer = null;
    if (phase.value !== 'playing') return;

    if (fromTilt && settings.controlMode === 'tilt' && detector) {
      const nextState = detector.completeFeedback();
      if (nextState === STATES.WAIT_RETURN) {
        pendingNextAfterReturn = true;
        waitingReturn.value = true;
        return;
      }
    } else if (detector) {
      detector.completeFeedback();
    }
    advanceToNextWord();
  }, FEEDBACK_MS);
}

function onTouchSkip() {
  handleAnswer(false, false);
}

function onTouchCorrect() {
  handleAnswer(true, false);
}

function onPause() {
  if (phase.value !== 'playing') return;
  if (roundTimer) {
    clearInterval(roundTimer);
    roundTimer = null;
  }
  phase.value = 'paused';
}

function onResume() {
  if (phase.value !== 'paused') return;
  detector?.reset(false);
  pendingNextAfterReturn = false;
  phase.value = 'playing';
  feedbackType.value = '';
  waitingReturn.value = false;
  startRoundTimer();
}

function onRestart() {
  clearAllTimers();
  phase.value = 'ready';
  timeLeft.value = settings.duration;
  timeDisplay.value = formatTimerDisplay(settings.duration);
  correctCount.value = 0;
  feedbackType.value = '';
  waitingReturn.value = false;
  onStartCountdown();
}

function onFinishEarly() {
  finishRound();
}

function finishRound() {
  clearAllTimers();
  stopAccelerometer();
  playSound('finish', settings.soundEnabled);
  triggerVibrate('finish', settings.vibrateEnabled);

  charadesStore.setLastRound({
    deckId: deckId.value,
    deckTitle: deckTitle.value,
    duration: duration.value,
    records: records.slice()
  });

  uni.redirectTo({
    url: '/packages/charades/pages/result/index'
  });
}

function onExitGame() {
  safeNavigateBack('/packages/charades/pages/home/index');
}

onLoad((options) => {
  const id = decodeURIComponent((options?.deckId as string) || 'life');
  const deck = getDeckById(id);
  if (!deck || deck.words.length === 0) {
    uni.showToast({ title: '词库不存在或为空', icon: 'none' });
    setTimeout(() => safeNavigateBack('/packages/charades/pages/home/index'), 800);
    return;
  }

  settings = getSettings();
  deckWords = deck.words;
  records = [];
  detector = createTiltDetector({
    feedbackMs: FEEDBACK_MS,
    invertTilt: settings.invertTilt
  });

  deckId.value = deck.id;
  deckTitle.value = deck.title;
  duration.value = settings.duration;
  durationLabel.value = formatDurationLabel(settings.duration);
  timeLeft.value = settings.duration;
  timeDisplay.value = formatTimerDisplay(settings.duration);
  controlMode.value = settings.controlMode;

  setKeepScreenOnSafe(true);
  startAccelerometer();
});

onHide(() => {
  if (phase.value === 'playing') {
    onPause();
  } else if (phase.value === 'countdown') {
    clearAllTimers();
    phase.value = 'ready';
  }
  stopAccelerometer();
});

onShow(() => {
  lockScreenOrientation('landscape');
  if (deckWords.length > 0 && !accelRunning) {
    startAccelerometer();
  }
});

onUnload(() => {
  clearAllTimers();
  stopAccelerometer();
  setKeepScreenOnSafe(false);
});
</script>

<style scoped>
.game-root {
  background-color: #1B2468;
  color: #FFFFFF;
  position: relative;
  transition: background-color 0.14s ease;
}

.game-root.feedback-correct {
  background-color: #007953;
}

.game-root.feedback-skip {
  background-color: #b34714;
}

.ready-stage {
  width: 100%;
  height: 100%;
  padding: max(calc(4 * var(--ls-h)), var(--sa-top)) calc(calc(5 * var(--ls-w)) + var(--sa-right))
    calc(calc(5 * var(--ls-h)) + var(--sa-bottom)) calc(calc(5 * var(--ls-w)) + var(--sa-left));
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ready-top {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.ghost-btn {
  min-width: 60px;
  text-align: center;
  line-height: 42px;
  font-size: 15px;
  font-weight: 700;
}

.deck-pill {
  color: var(--accent-yellow);
  font-size: 16px;
  font-weight: 700;
}

.ready-center {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}

.ready-title {
  font-size: min(calc(8.4 * var(--ls-h)), calc(6.5 * var(--ls-w)));
  font-weight: 900;
  margin-bottom: calc(2 * var(--ls-h));
}

.ready-sub {
  font-size: calc(4.5 * var(--ls-h));
  color: rgba(255, 255, 255, 0.86);
  font-weight: 600;
  max-width: calc(78 * var(--ls-w));
  line-height: 1.5;
  margin-bottom: calc(2 * var(--ls-h));
}

.upright-pill {
  font-size: 14px;
  color: #d8e7ff;
  margin-bottom: calc(4 * var(--ls-h));
}

.upright-ok {
  color: #a1efd2;
}

.start-cta {
  padding: 12px 30px;
  border-radius: 999px;
  background-color: #FFD233;
  color: #1A1A2E;
  border: 3px solid #1A1A2E;
  box-shadow: 0 5px 0 rgba(0, 0, 0, 0.32);
  font-size: 18px;
  font-weight: 900;
}

.countdown-stage {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background-color: #FFD233;
  color: #1A1A2E;
}

.countdown-tip {
  font-size: calc(6 * var(--ls-h));
  font-weight: 900;
  margin-bottom: calc(2 * var(--ls-h));
}

.countdown-num {
  font-size: calc(44 * var(--ls-h));
  font-weight: 900;
  line-height: 1;
}

.countdown-deck {
  margin-top: calc(2 * var(--ls-h));
  font-size: calc(5 * var(--ls-h));
  font-weight: 800;
  opacity: 0.75;
}

.play-stage {
  width: 100%;
  height: 100%;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: max(calc(4 * var(--ls-h)), var(--sa-top)) calc(calc(4 * var(--ls-w)) + var(--sa-right))
    calc(calc(4 * var(--ls-h)) + var(--sa-bottom)) calc(calc(4 * var(--ls-w)) + var(--sa-left));
}

.touch-layer {
  position: absolute;
  inset: 0;
  display: flex;
  z-index: 2;
}

.touch-half {
  flex: 1;
  height: 100%;
}

.hud-top {
  position: relative;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.hud-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
}

.pause-chip {
  padding: 0 16px;
  line-height: 40px;
  border: 2px solid white;
  border-radius: 12px;
  font-weight: 700;
  flex: none;
}

.score-chip {
  font-size: 15px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.timer-pill {
  padding: 5px 24px;
  border-radius: 999px;
  background-color: #FFD233;
  color: #1A1A2E;
  border: 3px solid #1A1A2E;
  box-shadow: 0 4px 0 rgba(0, 0, 0, 0.3);
  font-size: 24px;
  font-weight: 900;
}

.timer-urgent {
  background-color: #ad192e;
  color: #FFFFFF;
}

.hud-spacer {
  flex: 1;
}

.word-stage {
  position: relative;
  z-index: 1;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 0 calc(4 * var(--ls-w));
  pointer-events: none;
}

.word-main {
  font-weight: 900;
  letter-spacing: 4px;
  line-height: 1.12;
  color: #FFFFFF;
  text-shadow: 0 5px 0 rgba(0, 0, 0, 0.28);
}

.feedback-big {
  font-size: calc(24 * var(--ls-h));
  font-weight: 900;
  letter-spacing: 6px;
  text-shadow: 0 5px 0 rgba(0, 0, 0, 0.22);
}

.feedback-sub {
  margin-top: calc(3 * var(--ls-h));
  font-size: calc(5.5 * var(--ls-h));
  font-weight: 800;
  opacity: 0.92;
}

.hud-bottom {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.72);
  pointer-events: none;
}

.bottom-status {
  color: rgba(255, 255, 255, 0.88);
}

.pause-mask {
  position: fixed;
  inset: 0;
  z-index: 20;
  background-color: rgba(17, 20, 48, 0.78);
  display: flex;
  align-items: center;
  justify-content: center;
}

.pause-card {
  width: calc(68 * var(--ls-w));
  max-width: 460px;
  background-color: #FFFBF0;
  color: #1A1A2E;
  border: 4px solid #1A1A2E;
  border-radius: 22px;
  box-shadow: 0 8px 0 #1A1A2E;
  padding: 24px 26px;
  text-align: center;
}

.pause-title {
  display: block;
  font-size: 22px;
  font-weight: 900;
}

.pause-meta {
  display: block;
  margin-top: 6px;
  margin-bottom: 20px;
  font-size: 14px;
  font-weight: 700;
  color: #5C5E74;
}

.pause-btns {
  display: flex;
  gap: 12px;
}

.p-btn {
  flex: 1;
  padding: 12px 8px;
  border-radius: 14px;
  border: 3px solid #1A1A2E;
  box-shadow: 0 4px 0 #1A1A2E;
  font-size: 15px;
  font-weight: 900;
}

.p-btn-green {
  background-color: #007953;
  color: #FFFFFF;
}

.p-btn-yellow {
  background-color: #FFD233;
  color: #1A1A2E;
}

.p-btn-light {
  background-color: #FFFFFF;
  color: #1A1A2E;
}
.ready-top { justify-content: space-between; }
.ready-center { position: relative; padding-left: calc(24 * var(--ls-w)); }
.ready-rabbit { position: absolute; left: 0; width: calc(26 * var(--ls-w)); height: calc(48 * var(--ls-h)); }
.ready-sub { max-width: calc(62 * var(--ls-w)); font-size: clamp(15px, calc(4.5 * var(--ls-h)), 23px); }
.start-cta { border-radius: 14px; }
.timer-pill { border-radius: 12px; font-family: Arial, sans-serif; }
.hud-bottom { color: white; font-size: 15px; }
.hud-left { min-width: 0; }
.countdown-num { font-family: Arial, sans-serif; transform: skewX(-7deg); text-shadow: 4px 4px white, 8px 8px #ff795d; }
.p-btn-green { background: var(--accent-yellow); color: var(--ink); }
.p-btn-yellow { background: white; }
@media (max-height: 360px), (max-width: 360px) {
  .score-chip { font-size: 12px; }
  .hud-bottom, .upright-pill { font-size: 13px; }
  .pause-card { width: calc(82 * var(--ls-w)); padding: 16px; }
  .start-cta { font-size: 16px; padding: 10px 20px; }
}
</style>
