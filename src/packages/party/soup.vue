<template>
  <view class="table">
    <view class="bar"><view class="ink-btn" @tap="back">←</view>海龟汤</view>
    <view class="ink-box panel mint">
      <view class="label">🐢　汤面　{{ index + 1 }} / {{ stories.length }}</view>
      <view class="title">{{ story.title }}</view>
      <view class="copy">{{ story.puzzle }}</view>
    </view>
    <view class="ink-box panel">
      <view class="label">主持人指南</view>
      <view class="hint"
        >请一人先看汤底，再向大家读出汤面。其他人轮流提问，主持人只回答「是」「否」「无关」。</view
      >
      <view v-if="!solved" class="secret" @tap="toggle">
        <view v-if="visible" class="copy">{{ story.answer }}</view>
        <view v-else>🔒　主持人查看汤底</view>
        <view class="label">{{ visible ? '轻触收起 · 15 秒后自动隐藏' : '请避开其他玩家的视线' }}</view>
      </view>
      <view v-if="hint" class="copy">💡 {{ story.hint }}</view>
      <view v-if="solved" class="copy">🍲 {{ story.answer }}</view>
      <view v-else class="line">
        <view class="ink-btn action" @tap="hint = !hint">{{ hint ? '收起提示' : '给点提示' }}</view>
        <view class="ink-btn action ink-btn-yellow" @tap="reveal">公布汤底</view>
      </view>
    </view>
    <view class="line">
      <view v-if="index" class="ink-btn action" @tap="move(-1)">上一题</view>
      <view class="ink-btn action mint" @tap="move(1)">{{
        index === stories.length - 1 ? '洗牌再来' : '下一题 →'
      }}</view>
    </view>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { shuffleIndices } from '@/shared/utils/shuffle';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import { stories } from './stories';
import { back, usePrivateCard } from './table';
const { visible, toggle, hide } = usePrivateCard();
const key = 'party_soup_v1';
const shuffle = () => shuffleIndices(stories.map((_, i) => i));
const saved = readStorage<{ order: number[]; index: number } | null>(key, null);
const order = ref(saved?.order.length === stories.length ? saved.order : shuffle());
const index = ref(saved && order.value[saved.index] !== undefined ? saved.index : 0);
const story = computed(() => stories[order.value[index.value]]);
const hint = ref(false);
const solved = ref(false);
function reveal() {
  hide();
  uni.showModal({
    title: '公布汤底？',
    content: '所有人都能看到答案。',
    success: (res) => {
      if (res.confirm) solved.value = true;
    },
  });
}
function move(by: number) {
  hide();
  hint.value = solved.value = false;
  index.value += by;
  if (index.value === stories.length) {
    order.value = shuffle();
    index.value = 0;
  }
  writeStorage(key, { order: order.value, index: index.value });
}
move(0);
</script>
<style scoped>
@import './table.css';
</style>
