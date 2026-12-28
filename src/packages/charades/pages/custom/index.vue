<template>
  <view class="custom-shell landscape-viewport landscape-adaptive">
    <!-- 左侧词包导航栏 -->
    <view class="cus-left">
      <view class="left-top">
        <view role="button" tabindex="0" class="back-chip" hover-class="ink-btn-hover" @tap="onBackHome">← 返回</view>
        <text class="left-title">自定义词包</text>
      </view>

      <view role="button" tabindex="0" class="ink-btn ink-btn-yellow new-btn" hover-class="ink-btn-hover" @tap="onStartCreate">
        ＋ 新建词包
      </view>

      <scroll-view class="deck-scroll" scroll-y enhanced :show-scrollbar="false">
        <view v-if="decks.length === 0" class="empty-box">
          <text class="empty-txt">还没有词包</text>
          <view role="button" tabindex="0" class="ink-btn demo-btn" hover-class="ink-btn-hover" @tap="onCreateDemo">
            一键生成示例
          </view>
        </view>

        <view v-else class="deck-list">
          <view role="button" tabindex="0"
            v-for="item in decks"
            :key="item.id"
            class="deck-item"
            :class="{ 'deck-item-active': form.id === item.id }"
            @tap="onSelectDeck(item.id)"
          >
            <view class="item-badge" :style="{ backgroundColor: item.color }">{{ item.emoji }}</view>
            <view class="item-meta">
              <text class="item-name">{{ item.title }}</text>
              <text class="item-count">{{ item.words.length }} 个词</text>
            </view>
          </view>
        </view>
      </scroll-view>
    </view>

    <!-- 右侧实时编辑区（右侧顶部留白避开微信胶囊） -->
    <view class="ink-box cus-right">
      <view class="editor-top">
        <view role="button" tabindex="0" class="emoji-trigger" :style="{ backgroundColor: form.color }" @tap="onCycleStyle">
          {{ form.emoji }}
        </view>
        <input
          v-model="form.title"
          class="title-input" aria-label="词包名称"
          placeholder="词包名称，如好友趣事"
          :maxlength="14"
        />
        <view role="button" tabindex="0" class="style-hint" @tap="onCycleStyle">换配色</view>
      </view>

      <view class="style-strip">
        <view class="strip-group">
          <view role="button" tabindex="0"
            v-for="emoji in EMOJI_OPTIONS"
            :key="emoji"
            class="mini-dot"
            :class="{ 'dot-on': form.emoji === emoji }"
            @tap="form.emoji = emoji"
          >
            {{ emoji }}
          </view>
        </view>
        <view class="strip-group">
          <view role="button" tabindex="0"
            v-for="color in COLOR_OPTIONS"
            :key="color"
            class="mini-dot" :aria-label="'配色 ' + color"
            :class="{ 'dot-on': form.color === color }"
            :style="{ backgroundColor: color }"
            @tap="form.color = color"
          ></view>
        </view>
      </view>

      <textarea
        v-model="form.rawWords"
        class="words-area" aria-label="词条列表"
        placeholder="每行一个词，也可以用逗号或顿号分隔。&#10;例如：迟到王、抢麦麦霸、点菜困难症"
        :maxlength="4000"
      />

      <view class="editor-footer">
        <view class="stat-wrap">
          <text class="stat-main">{{ parsed.words.length >= 3 ? parsed.words.length + ' 个词' : '还差 ' + (3 - parsed.words.length) + ' 个词' }}</text>
          <text class="stat-sub">自动去重，仅存本机</text>
        </view>
        <view class="footer-btns">
          <view role="button" tabindex="0"
            v-if="form.id"
            class="ink-btn ink-btn-danger f-btn-del"
            hover-class="ink-btn-hover"
            @tap="onDeleteCurrent"
          >
            删除
          </view>
          <view role="button" tabindex="0" class="ink-btn f-btn-save" hover-class="ink-btn-hover" @tap="onSaveDeck">保存</view>
          <view role="button" tabindex="0" class="ink-btn ink-btn-primary f-btn-play" hover-class="ink-btn-hover" @tap="onSaveAndPlay">
            保存并开玩
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import {
  deleteCustomDeck,
  getCustomDecks,
  upsertCustomDeck,
  type CustomDeck
} from '../../utils/storage';
import { parseBatchWords, validateDeckInput } from '../../utils/validator';
import { lockScreenOrientation, safeNavigateBack } from '@/shared/utils/platform';

const COLOR_OPTIONS = ['#A7F3D0', '#FDE68A', '#FBCFE8', '#BFDBFE', '#FED7AA', '#DDD6FE'];
const EMOJI_OPTIONS = ['✨', '🎉', '🔥', '🍻', '🎤', '🎯'];

const decks = ref<CustomDeck[]>([]);
const form = reactive({
  id: '',
  title: '',
  color: COLOR_OPTIONS[0],
  emoji: EMOJI_OPTIONS[0],
  rawWords: ''
});

const parsed = computed(() => parseBatchWords(form.rawWords));

function fillFormFromDeck(deck: CustomDeck) {
  form.id = deck.id;
  form.title = deck.title;
  form.color = deck.color || COLOR_OPTIONS[0];
  form.emoji = deck.emoji || EMOJI_OPTIONS[0];
  form.rawWords = deck.words.join('\n');
}

function loadDecks(autoSelectFirst = false) {
  const list = getCustomDecks();
  decks.value = list;
  if (autoSelectFirst && !form.id && list.length > 0) {
    fillFormFromDeck(list[0]);
  }
}

onShow(() => {
  lockScreenOrientation('landscape');
  loadDecks(true);
});

function onBackHome() {
  safeNavigateBack('/packages/charades/pages/home/index');
}

function onStartCreate() {
  form.id = '';
  form.title = '';
  form.color = COLOR_OPTIONS[Math.floor(Math.random() * COLOR_OPTIONS.length)];
  form.emoji = EMOJI_OPTIONS[Math.floor(Math.random() * EMOJI_OPTIONS.length)];
  form.rawWords = '';
}

function onCreateDemo() {
  const created = upsertCustomDeck({
    title: '好友聚会专场',
    color: '#FDE68A',
    emoji: '🍻',
    words: ['迟到王', '抢麦麦霸', '拍照闭眼', '点菜困难症', 'AA制', '喝断片', '深夜放毒', '下次一定']
  });
  loadDecks(false);
  fillFormFromDeck(created);
  uni.showToast({ title: '已生成示例词包', icon: 'success' });
}

function onSelectDeck(id: string) {
  const target = getCustomDecks().find((d) => d.id === id);
  if (target) {
    fillFormFromDeck(target);
  }
}

function onCycleStyle() {
  const nextColorIdx = (COLOR_OPTIONS.indexOf(form.color) + 1) % COLOR_OPTIONS.length;
  const nextEmojiIdx = (EMOJI_OPTIONS.indexOf(form.emoji) + 1) % EMOJI_OPTIONS.length;
  form.color = COLOR_OPTIONS[nextColorIdx];
  form.emoji = EMOJI_OPTIONS[nextEmojiIdx];
}

function persistCurrentForm(): CustomDeck | null {
  const check = validateDeckInput(form.title, parsed.value.words);
  if (!check.valid) {
    uni.showToast({ title: check.message, icon: 'none' });
    return null;
  }
  const saved = upsertCustomDeck({
    id: form.id || undefined,
    title: form.title.trim(),
    color: form.color,
    emoji: form.emoji,
    words: parsed.value.words
  });
  loadDecks(false);
  fillFormFromDeck(saved);
  return saved;
}

function onSaveDeck() {
  const saved = persistCurrentForm();
  if (saved) {
    uni.showToast({ title: '词包已保存', icon: 'success' });
  }
}

function onSaveAndPlay() {
  const saved = persistCurrentForm();
  if (!saved) return;
  uni.navigateTo({
    url: `/packages/charades/pages/game/index?deckId=${encodeURIComponent(saved.id)}`
  });
}

function onDeleteCurrent() {
  if (!form.id) return;
  const targetId = form.id;
  uni.showModal({
    title: '删除词包',
    content: '删除后无法恢复，确认删除当前词包吗？',
    confirmColor: '#BE123C',
    success(res) {
      if (res.confirm) {
        deleteCustomDeck(targetId);
        const remaining = getCustomDecks();
        decks.value = remaining;
        if (remaining.length > 0) {
          fillFormFromDeck(remaining[0]);
        } else {
          onStartCreate();
        }
        uni.showToast({ title: '已删除', icon: 'none' });
      }
    }
  });
}
</script>

<style scoped>
.custom-shell {
  padding: max(10px, env(safe-area-inset-top)) calc(14px + env(safe-area-inset-right))
    calc(10px + env(safe-area-inset-bottom)) calc(14px + env(safe-area-inset-left));
  display: flex;
  gap: clamp(10px, 1.8vw, 16px);
  background-color: #FFFBF0;
}

.cus-left {
  width: clamp(195px, 30vw, 260px);
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.left-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.back-chip {
  font-size: 14px;
  font-weight: 700;
  line-height: 44px;
}

.left-title {
  font-size: 15px;
  font-weight: 900;
}

.new-btn {
  height: 36px;
  font-size: 12.5px;
  flex-shrink: 0;
}

.deck-scroll {
  flex: 1;
  height: 0;
}

.empty-box {
  background-color: #FFFFFF;
  border: 2px dashed #C7C2B4;
  border-radius: 14px;
  padding: 18px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.empty-txt {
  font-size: 12px;
  font-weight: 700;
  color: #5C5E74;
}

.demo-btn {
  padding: 6px 14px;
  font-size: 11.5px;
}

.deck-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-bottom: 8px;
}

.deck-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  background-color: #FFFFFF;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
}

.deck-item-active {
  background-color: #FEF3C7;
  box-shadow: 0 3px 0 #1A1A2E;
}

.item-badge {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1.5px solid #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.item-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.item-name {
  font-size: 12.5px;
  font-weight: 900;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-count {
  font-size: 10.5px;
  font-weight: 700;
  color: #5C5E74;
}

.cus-right {
  flex: 1;
  height: 100%;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.editor-top {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 92px;
  flex-shrink: 0;
}

.emoji-trigger {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 2px solid #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.title-input {
  flex: 1;
  height: 34px;
  background-color: #FFFBF0;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 800;
}

.style-hint {
  font-size: 11px;
  font-weight: 800;
  color: #5C5E74;
  flex-shrink: 0;
}

.style-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.strip-group {
  display: flex;
  gap: 5px;
}

.mini-dot {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: 1px solid var(--ink);
  background: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
}

.dot-on {
  box-shadow: 0 0 0 2px #1A1A2E;
  transform: scale(1.08);
}

.words-area {
  flex: 1;
  width: 100%;
  min-height: 80px;
  background-color: #FFFBF0;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
  padding: 8px 10px;
  font-size: 12.5px;
  line-height: 1.5;
}

.editor-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.stat-wrap {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.stat-main {
  font-size: 14px;
  font-weight: 800;
}

.stat-sub {
  font-size: 10.5px;
  font-weight: 700;
  color: #5C5E74;
}

.footer-btns {
  display: flex;
  gap: 7px;
}

.f-btn-del {
  padding: 0 11px;
  height: 34px;
  font-size: 12px;
}

.f-btn-save {
  padding: 0 14px;
  height: 34px;
  font-size: 12px;
}

.f-btn-play {
  padding: 0 14px;
  height: 34px;
  font-size: 12px;
}
/* #ifdef H5 */
.editor-top {
  padding-right: 0;
}

@media (orientation: portrait) {
  .custom-shell {
    flex-direction: column;
    padding: calc(env(safe-area-inset-top) + 14px) 14px calc(env(safe-area-inset-bottom) + 24px);
    gap: 12px;
  }

  .cus-left {
    width: 100%;
    height: auto;
  }

  .deck-scroll {
    flex: none;
    height: auto;
    max-height: 160px;
  }

  .cus-right {
    width: 100%;
    height: auto;
    min-height: 360px;
  }

  .style-strip {
    flex-wrap: wrap;
  }

  .words-area {
    min-height: 180px;
  }
}
/* #endif */
.left-title { font-size: 18px; }
.new-btn, .demo-btn, .footer-btns .ink-btn { min-height: 42px; font-size: 14px; }
.footer-btns { flex-shrink: 0; }
.footer-btns .ink-btn { white-space: nowrap; padding: 0 10px; }
.f-btn-play { background: var(--ink); color: var(--accent-yellow); }
.title-input { font-size: 16px; min-width: 0; height: 42px; background: white; }
.style-hint { font-size: 13px; line-height: 40px; }
.item-name, .empty-txt { font-size: 15px; }
.item-count, .stat-sub { font-size: 13px; }
.cus-right { overflow-y: auto; }
.words-area { font-size: 16px; background: var(--bg-paper); }
@media (orientation: portrait) {
  .custom-shell { max-width: 540px; margin: auto; }
  .cus-right { flex: none; overflow: visible; min-height: 420px; padding: 14px; gap: 14px; }
  .editor-footer { flex-direction: column; align-items: stretch; gap: 12px; }
  .stat-wrap { justify-content: space-between; }
  .footer-btns .ink-btn { flex: 1; }
  .strip-group { width: 100%; justify-content: space-between; }
  .mini-dot { width: 35px; height: 35px; }
}
@media (orientation: landscape) and (max-width: 760px) {
  .stat-sub { display: none; }
  .mini-dot { width: 25px; height: 25px; }
  .strip-group { gap: 4px; }
  .footer-btns .ink-btn { padding: 0 7px; }
}
</style>
