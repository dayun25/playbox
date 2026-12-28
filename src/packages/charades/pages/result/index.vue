<template>
  <view class="result-shell landscape-viewport landscape-adaptive">
    <!-- 左侧固定战绩汇总与操作区 -->
    <view class="res-left">
      <view class="score-hero">
        <view class="badge-banner">{{ badge.title }}</view>
        <view class="score-line">
          <text>答对</text>
          <text class="score-big tabular-nums">{{ correctCount }}</text>
          <text>题</text>
        </view>
        <view v-if="totalCount" class="score-meta">
          <text>正确率 {{ accuracy }}%</text>
          <text>最多连对 {{ longestRun }} 题</text>
        </view>
        <text v-else class="score-meta">本局没有判定记录</text>
      </view>

      <view class="actions-wrap">
        <view class="action-row">
          <view role="button" tabindex="0" class="ink-btn btn-hub" hover-class="ink-btn-hover" @tap="onBackHub">← 大厅</view>
          <view role="button" tabindex="0" class="ink-btn btn-back" hover-class="ink-btn-hover" @tap="onBackHome">换词库</view>
          <view role="button" tabindex="0" class="ink-btn ink-btn-yellow btn-again" hover-class="ink-btn-hover" @tap="onPlayAgain">
            再来一局
          </view>
        </view>
        <!-- #ifdef MP-WEIXIN -->
        <button class="ink-btn btn-share" hover-class="ink-btn-hover" open-type="share">
          分享战绩给好友
        </button>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view role="button" tabindex="0" class="ink-btn btn-share" hover-class="ink-btn-hover" @tap="onNativeShare">
          分享战绩给好友
        </view>
        <!-- #endif -->
      </view>
    </view>

    <!-- 右侧可滚动 2 列词条纠错复盘墙 -->
    <view class="res-right">
      <view class="review-header">
        <text class="review-title">{{ deckTitle }} · {{ totalCount }} 题</text>
        <text v-if="records.length" class="review-tip">点词条改判</text>
      </view>

      <view v-if="records.length === 0" class="ink-box empty-records">
        <text class="empty-text">点「再来一局」继续猜词。</text>
      </view>

      <scroll-view v-else class="review-scroll" scroll-y enhanced :show-scrollbar="false">
        <view class="review-grid">
          <view role="button" tabindex="0"
            v-for="(item, index) in records"
            :key="index"
            class="review-row"
            hover-class="row-hover"
            @tap="onToggleRecord(index)"
          >
            <view class="row-left">
              <text class="row-num">{{ index + 1 }}</text>
              <text class="row-word">{{ item.word }}</text>
            </view>
            <view class="status-tag" :class="item.correct ? 'tag-ok' : 'tag-skip'">
              {{ item.correct ? '✓ 答对' : '✕ 跳过' }}
            </view>
          </view>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShareAppMessage, onShow } from '@dcloudio/uni-app';
import { useCharadesStore, type CharadesRecord } from '../../store';
import { getScoreBadge } from '../../utils/deck';
import { getSettings } from '../../utils/storage';
import { triggerVibrate } from '@/shared/utils/audio';
import { lockScreenOrientation, safeNavigateBack, shareTextNative } from '@/shared/utils/platform';

const charadesStore = useCharadesStore();

const deckId = ref('life');
const deckTitle = ref('比划词卡');
const records = ref<CharadesRecord[]>([]);

const totalCount = computed(() => records.value.length);
const correctCount = computed(() => records.value.filter((r) => r.correct).length);
const accuracy = computed(() =>
  totalCount.value > 0 ? Math.round((correctCount.value / totalCount.value) * 100) : 0
);
const longestRun = computed(() => {
  let run = 0;
  let best = 0;
  for (const record of records.value) {
    run = record.correct ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
});
const badge = computed(() => getScoreBadge(correctCount.value, totalCount.value));

onLoad(() => {
  const round = charadesStore.lastRound;
  if (round) {
    deckId.value = round.deckId || 'life';
    deckTitle.value = round.deckTitle || '比划词卡';
    records.value = (round.records || []).map((r) => ({ ...r }));
  }
});

onShow(() => {
  lockScreenOrientation('landscape');
});

function onNativeShare() {
  const summary =
    totalCount.value > 0
      ? `我们在「大云的百宝箱 · 比划词卡」${deckTitle.value} 答对了 ${correctCount.value}/${totalCount.value} 题（正确率 ${accuracy.value}%，称号：${badge.value.title}）！`
      : '聚会破冰神器「大云的百宝箱 · 比划词卡」，手机举头顶来一局！';
  shareTextNative({ title: '比划词卡战绩', summary });
}

function onToggleRecord(index: number) {
  const item = records.value[index];
  if (!item) return;
  item.correct = !item.correct;
  triggerVibrate('tap', getSettings().vibrateEnabled);
}

function onPlayAgain() {
  uni.redirectTo({
    url: `/packages/charades/pages/game/index?deckId=${encodeURIComponent(deckId.value)}`
  });
}

function onBackHome() {
  safeNavigateBack('/packages/charades/pages/home/index');
}

function onBackHub() {
  lockScreenOrientation('portrait');
  uni.reLaunch({ url: '/pages/hub/index' });
}

onShareAppMessage(() => {
  const title =
    totalCount.value > 0
      ? `我们在「比划词卡」${deckTitle.value} 答对了 ${correctCount.value} 题，敢来挑战吗？`
      : '聚会破冰神器「比划词卡」，手机举头顶来一局！';
  return {
    title,
    path: '/packages/charades/pages/home/index'
  };
});
</script>

<style scoped>
.result-shell {
  padding: max(12px, env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right))
    calc(12px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));
  display: flex;
  gap: clamp(10px, 2vw, 18px);
  background-color: #FFFBF0;
}

.res-left {
  width: clamp(216px, 34vw, 290px);
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
}

.score-hero {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-evenly;
  padding: 10px 0 0;
  border: 2px solid #1A1A2E;
  border-radius: 16px;
  overflow: hidden;
  box-shadow: 0 4px 0 #1A1A2E;
  background-color: #FFD233;
  background-image: repeating-conic-gradient(from 5deg at 50% 55%, #FFE580 0deg 9deg, transparent 9deg 22.5deg);
}

.badge-banner {
  margin: auto 0;
  padding: 3px 18px;
  transform: rotate(-4deg) skewX(-9deg);
  background: #1A1A2E;
  box-shadow: 4px 4px 0 #FF664C;
  color: white;
  font-size: clamp(16px, 5vh, 24px);
  font-weight: 900;
  letter-spacing: 2px;
}

.score-line {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 10px;
  font-size: 16px;
  font-weight: 900;
  margin: auto 0;
}

.score-big {
  font: 1000 clamp(68px, 28vh, 128px)/1 Arial, sans-serif;
  letter-spacing: -0.05em;
  padding-right: 0.05em;
  transform: skewX(-8deg);
  text-shadow: 3px 3px white, 6px 6px #FF664C;
}

.score-meta {
  align-self: stretch;
  display: flex;
  justify-content: space-evenly;
  background: #1A1A2E;
  color: white;
  font-size: 13px;
  font-weight: 700;
  padding: 8px 0;
  margin-top: 8px;
}

.score-meta text + text {
  color: #FFDE59;
}

.actions-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.action-row {
  display: flex;
  gap: 8px;
}

.btn-hub {
  flex: 0.95;
  height: clamp(36px, 10vh, 44px);
  font-size: 12.5px;
  background-color: #FFFBF0;
}

.btn-back {
  flex: 1;
  height: clamp(36px, 10vh, 44px);
  font-size: 12.5px;
}

.btn-again {
  flex: 1.25;
  height: clamp(36px, 10vh, 44px);
  font-size: 13px;
}

.btn-share {
  width: 100%;
  height: clamp(34px, 9.5vh, 42px);
  font-size: 12.5px;
}

.res-right {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.review-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 98px 8px 2px;
  flex-shrink: 0;
}

.review-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 900;
}

.review-tip {
  flex-shrink: 0;
  font-size: 11.5px;
  font-weight: 700;
  color: #5C5E74;
}

.empty-records {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  text-align: center;
}

.empty-text {
  font-size: 13px;
  color: #5C5E74;
  font-weight: 700;
}

.review-scroll {
  flex: 1;
  height: 0;
}

.review-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding-bottom: 10px;
}

.review-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  background-color: #FFFFFF;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
  box-shadow: 0 2px 0 #1A1A2E;
}

.row-hover {
  transform: scale(0.98);
}

.row-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.row-num {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background-color: #FFFBF0;
  border: 1.5px solid #1A1A2E;
  font-size: 11px;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.row-word {
  font-size: 13px;
  font-weight: 900;
  color: #1A1A2E;
  overflow-wrap: anywhere;
}

.status-tag {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1.5px solid #1A1A2E;
  font-size: 10.5px;
  font-weight: 900;
  flex-shrink: 0;
}

.tag-ok {
  background-color: #5EEAD4;
  color: #1A1A2E;
}

.tag-skip {
  background-color: #FFD8B8;
  color: #9A3412;
}

@media (max-width: 720px) and (orientation: landscape) {
  .review-grid {
    grid-template-columns: 1fr;
  }
  .score-big {
    font-size: 21vh;
  }
}

/* #ifdef H5 */
.review-header {
  padding-right: 2px;
}

@media (orientation: portrait) {
  .result-shell {
    flex-direction: column;
    padding: calc(env(safe-area-inset-top) + 16px) 16px calc(env(safe-area-inset-bottom) + 26px);
    gap: 16px;
  }

  .res-left {
    width: 100%;
    height: auto;
  }

  .score-hero {
    flex: none;
    height: 232px;
  }

  .score-big {
    font-size: 108px;
  }

  .btn-hub,
  .btn-back,
  .btn-again,
  .btn-share {
    height: 44px;
  }

  .res-right {
    width: 100%;
    height: auto;
    flex: none;
  }

  .review-scroll {
    height: auto;
  }

  .review-grid {
    grid-template-columns: 1fr;
  }
}
/* #endif */
.res-left .btn-share { box-shadow: none; border: 1px solid #aaa797; background: transparent; color: var(--ink); }
.review-tip { font-size: 13px; }
.btn-share, .action-row .ink-btn { font-size: 14px; }
@media (orientation: portrait) {
  .result-shell { max-width: 540px; margin: auto; }
  .review-row { min-height: 52px; }
  .review-scroll { flex: none; }
}
@media (orientation: landscape) and (max-height: 350px) {
  .score-big { font-size: 19vh; }
  .badge-banner { font-size: 15px; }
  .score-meta { padding: 5px 0; font-size: 12px; }
  .action-row .ink-btn { font-size: 12px; }
}
</style>
