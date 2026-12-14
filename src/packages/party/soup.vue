<template>
  <view class="table">
    <view class="bar"><view class="ink-btn" @tap="back">←</view>海龟汤</view>
    <view v-if="selecting" class="ink-box panel">
      <view class="label">选一锅汤 · 共 {{ stories.length }} 题</view>
      <ThemePicker :items="soupThemes" :selected="filter" @pick="pickTheme" />
      <view class="filters">
        <view
          v-for="value in levelOptions"
          :key="value"
          class="chip"
          :class="{ chosen: level === value }"
          @tap="pickLevel(value)"
          >{{ value || '全难度' }}</view
        >
      </view>
      <view class="filters">
        <view
          v-for="value in styleOptions"
          :key="value"
          class="chip"
          :class="{ chosen: styleFilter === value }"
          @tap="pickStyle(value)"
          >{{ value === '常规' ? '排除惊悚' : value || '全风格' }}</view
        >
      </view>
      <view class="ink-btn action mint" @tap="choose()">随机开一题 · {{ candidates.length }} 题</view>
      <view v-if="order.length" class="link" @tap="selecting = false">继续《{{ story.title }}》</view>
      <view class="line search">
        <input class="grow" v-model="query" placeholder="搜索题名" :maxlength="30" @input="page = 0" />
        <view v-if="query" class="link" @tap="clearSearch">清空</view>
      </view>
      <view v-if="matches.length" class="line pager">
        <view class="ink-btn choose" :class="{ dim: page === 0 }" @tap="page > 0 && page--">上一页</view>
        <picker :range="ranges" :value="page" @change="page = Number($event.detail.value)">
          <view class="label">{{ ranges[page] }} / {{ matches.length }} ▾</view>
        </picker>
        <view
          class="ink-btn choose"
          :class="{ dim: page + 1 === ranges.length }"
          @tap="page + 1 < ranges.length && page++"
          >下一页</view
        >
      </view>
      <view v-else class="hint">没有找到这道题，试试其他题名或切换主题。</view>
      <view v-for="entry in visibleRows" :key="entry.id" class="line story-row" @tap="choose(entry.id)">
        <text class="number">{{ entry.number }}</text>
        <view class="grow">
          <view>{{ stories[entry.id].title }}</view>
          <view class="meta"
            >{{ stories[entry.id].level
            }}{{ stories[entry.id].style === '悬疑惊悚' ? ' · 悬疑惊悚' : '' }}</view
          >
        </view>
        <text class="label">{{ filter ? '→' : stories[entry.id].theme + ' →' }}</text>
      </view>
    </view>
    <block v-else>
      <view class="ink-box panel mint">
        <view class="line">
          <view class="label grow">🐢 {{ story.theme }} · {{ index + 1 }} / {{ order.length }}</view>
          <view class="ink-btn choose" @tap="openPicker">换主题 / 选题</view>
        </view>
        <view class="meta">{{ story.level }}{{ story.style === '悬疑惊悚' ? ' · 悬疑惊悚' : '' }}</view>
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
          <view class="label">{{
            visible ? '轻触收起 · 15 秒后自动隐藏' : '请避开其他玩家的视线'
          }}</view>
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
          index === order.length - 1 ? '洗牌再来' : '下一题 →'
        }}</view>
      </view>
    </block>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { shuffleIndices } from '@/shared/utils/shuffle';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import ThemePicker from './ThemePicker.vue';
import { stories, soupThemes, storyIds, restoreOrder, levels, styles } from './stories';
import { back, usePrivateCard } from './table';
const { visible, toggle, hide } = usePrivateCard();
const key = 'party_soup_v1';
const levelOptions = ['', ...levels];
const styleOptions = ['', ...styles];
type Progress = { order: number[]; index: number; theme?: string; level?: string; style?: string };
const saved = readStorage<Progress | null>(key, null);
const theme = ref(saved?.theme && soupThemes.includes(saved.theme) ? saved.theme : '');
const filter = ref(theme.value);
const activeLevel = ref<string>(levels.find((x) => x === saved?.level) || '');
const activeStyle = ref<string>(styles.find((x) => x === saved?.style) || '');
const level = ref(activeLevel.value);
const styleFilter = ref(activeStyle.value);
const candidates = computed(() => storyIds(filter.value, level.value, styleFilter.value));
const query = ref('');
const page = ref(0);
const pageSize = 10;
const matches = computed(() => {
  const term = query.value.trim();
  const allowed = new Set(candidates.value);
  return storyIds(filter.value)
    .map((id, i) => ({ id, number: i + 1 }))
    .filter((entry) => allowed.has(entry.id) && stories[entry.id].title.includes(term));
});
const ranges = computed(() =>
  Array.from(
    { length: Math.ceil(matches.value.length / pageSize) },
    (_, i) => i * pageSize + 1 + '–' + Math.min((i + 1) * pageSize, matches.value.length),
  ),
);
const visibleRows = computed(() =>
  matches.value.slice(page.value * pageSize, (page.value + 1) * pageSize),
);
function clearSearch() {
  query.value = '';
  page.value = 0;
}
function pickTheme(value: string) {
  filter.value = value;
  clearSearch();
}
function pickLevel(value: string) {
  level.value = value;
  if (!candidates.value.length) styleFilter.value = '';
  page.value = 0;
}
function pickStyle(value: string) {
  styleFilter.value = value;
  if (!candidates.value.length) level.value = '';
  page.value = 0;
}
const prior = Array.isArray(saved?.order) ? saved.order : [];
const order = ref(restoreOrder(candidates.value, prior, saved?.index ?? -1, shuffleIndices));
const valid = order.value.length > 0;
const index = ref(valid ? saved!.index : 0);
const story = computed(() => stories[order.value[index.value]]);
const selecting = ref(!valid);
function openPicker() {
  hide();
  level.value = activeLevel.value;
  styleFilter.value = activeStyle.value;
  pickTheme(theme.value);
  page.value = Math.floor(candidates.value.indexOf(order.value[index.value]) / pageSize);
  selecting.value = true;
}
function choose(id?: number) {
  if (!candidates.value.length) return;
  theme.value = filter.value;
  activeLevel.value = level.value;
  activeStyle.value = styleFilter.value;
  const rest = shuffleIndices(candidates.value.filter((i) => i !== id));
  order.value = id === undefined ? rest : [id, ...rest];
  index.value = 0;
  selecting.value = false;
  move(0);
}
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
  if (index.value === order.value.length) {
    order.value = shuffleIndices(storyIds(theme.value, activeLevel.value, activeStyle.value));
    index.value = 0;
  }
  writeStorage(key, {
    theme: theme.value,
    level: activeLevel.value,
    style: activeStyle.value,
    order: order.value,
    index: index.value,
  });
}
if (valid) move(0);
</script>
<style scoped>
@import './table.css';
.filters {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.chip {
  flex: 1;
  text-align: center;
  padding: 9px 0;
  border-radius: 10px;
  background: #f1f0ea;
  font-size: 13px;
  font-weight: 800;
}
.chosen {
  background: var(--ink);
  color: white;
}
.meta {
  font-size: 12px;
  opacity: 0.8;
  line-height: 1.6;
}
.story-row .grow {
  padding: 8px 0;
}
.search {
  padding: 0 12px;
  border: 2px solid var(--ink);
  border-radius: 12px;
  background: white;
}
.search input {
  min-width: 0;
  height: 42px;
}
.pager {
  justify-content: space-between;
  gap: 4px;
  margin: 14px 0;
}
.pager .label {
  letter-spacing: 0;
  padding: 8px 0;
}
.dim {
  opacity: 0.45;
}
.number {
  color: #62637a;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.story-row {
  min-height: 48px;
  border-top: 1px dashed #ccc;
  font-weight: 700;
}
.choose {
  padding: 8px;
  font-size: 13px;
}
</style>
