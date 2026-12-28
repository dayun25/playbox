<template>
  <view class="lobby-page">
    <!-- 顶部栏（固定不随页面滚动） -->
    <view class="top-bar">
      <view role="button" tabindex="0" class="back-btn" hover-class="ink-btn-hover" @tap="onBackHub">← 大厅</view>
      <text class="page-title">全能计分板</text>
      <view class="spacer"></view>
    </view>

    <view class="book-tabs">
      <view role="button" tabindex="0" class="book-tab" :aria-pressed="online" :class="{ 'ink-btn-yellow': online }" @tap="online = true">联机房间</view>
      <view role="button" tabindex="0" class="book-tab" :aria-pressed="!online" :class="{ 'local-on': !online }" @tap="online = false">本地账本</view>
    </view>
    <!-- 中部可滚动内容区 -->
    <scroll-view :key="String(online)" class="lobby-scroll" scroll-y enhanced :show-scrollbar="false">
      <view class="lobby-scroll-inner">
        <!-- 新建对局卡片（无需选人数，开房后好友进房自动加入） -->
        <view class="setup-card">
      <view class="setup-intro">
        <view>
          <view class="card-title">{{ online ? '开一间联机房' : '新建本地账本' }}</view>
          <view class="card-tip">{{ online ? '分享房间号，大家一起记分' : '一台手机记分，账本保存在本机' }}</view>
        </view>
        <image class="mascot" src="/static/score-penguin.svg" mode="aspectFit" aria-hidden="true" />
      </view>

      <!-- 对局标题 -->
      <input
        v-model="form.title"
        class="title-input"
        aria-label="对局名称" placeholder="对局名称，例如周五麻将局"
        :maxlength="16"
      />

      <!-- 房主微信名片条 -->
      <view role="button" tabindex="0" class="host-card" hover-class="ink-btn-hover" @tap="openWechatAuthModal('profile')">
        <view class="host-left">
          <image
            v-if="appStore.avatarUrl"
            class="host-avatar"
            :src="appStore.avatarUrl"
            mode="aspectFill"
          />
          <view v-else class="host-avatar-empty">👤</view>
          <view class="host-info">
            <!-- #ifdef MP-WEIXIN -->
            <text class="host-name">
              {{ appStore.nickname && appStore.nickname !== '我' ? appStore.nickname : '点击获取微信头像和昵称' }}
            </text>
            <text class="host-sub">开局后将展示你的微信信息</text>
            <!-- #endif -->
            <!-- #ifndef MP-WEIXIN -->
            <text class="host-name">
              {{ appStore.nickname && appStore.nickname !== '我' ? appStore.nickname : '设置你的昵称' }}
            </text>
            <text class="host-sub">入座时使用这张名片</text>
            <!-- #endif -->
          </view>
        </view>
        <text class="host-action">{{ appStore.hasWechatProfile ? '编辑名片' : '设置名片' }}</text>
      </view>

      <!-- 初始分 -->
      <view class="advanced-row">
        <view class="adv-col">
          <text class="block-label">每人初始分</text>
          <view class="init-chips">
            <view role="button" tabindex="0"
              v-for="v in [0, 100]"
              :key="v"
              class="mini-chip" :aria-pressed="form.initialScore === v"
              :class="{ 'mini-chip-on': form.initialScore === v }"
              @tap="selectInitial(v)"
            >
              {{ v }}{{ form.initialScore === v ? ' ✓' : '' }}
            </view>
            <input
              v-model="form.customInitText"
              class="mini-input" aria-label="自定义初始分"
              type="digit"
              placeholder="自定义"
              @blur="onCustomInitBlur"
            />
          </view>
        </view>
      </view>

      <view role="button" tabindex="0" v-if="!online" class="ink-btn btn-main-full local-on" @tap="onCreateLocal">开始本地记分</view>
      <view v-else class="start-actions-col">
        <!-- #ifdef H5 -->
        <view role="button" tabindex="0" class="ink-btn ink-btn-yellow btn-main-full" @tap="onCreateCloud">创建联机房间</view>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <view class="start-sync-row">
          <view role="button" tabindex="0"
            class="ink-btn btn-lan"
            hover-class="ink-btn-hover"
            @tap="onCreateLan"
          >
            局域网开房
          </view>
          <view role="button" tabindex="0"
            class="ink-btn ink-btn-yellow btn-cloud"
            hover-class="ink-btn-hover"
            @tap="onCreateCloud"
          >
            跨网云开房
          </view>
        </view>
        <!-- #endif -->
      </view>
    </view>

    <!-- 加入好友房间 -->
    <view v-if="online" class="join-card">
      <view class="card-head">
        <text class="card-title">加入好友房间</text>
        <!-- #ifdef H5 -->
        <text class="card-tip">也可通过邀请链接加入</text>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <text class="card-tip">
          {{ store.isCloudConfigured ? `${store.cloudProviderLabel} + 局域网` : '支持同 Wi-Fi 局域网免配置直连' }}
        </text>
        <!-- #endif -->
      </view>

      <!-- 附近同 Wi-Fi 自动发现的局域网房间 -->
      <view v-if="nearbyLanRooms.length > 0" class="lan-nearby">
        <text class="lan-nearby-title">附近的局域网房间</text>
        <view role="button" tabindex="0"
          v-for="rm in nearbyLanRooms"
          :key="rm.roomCode"
          class="lan-room-row"
          hover-class="ink-btn-hover"
          @tap="onQuickJoinLan(rm.roomCode)"
        >
          <view class="lan-room-info">
            <text class="lan-room-name">{{ rm.title }}</text>
            <text class="lan-room-sub">{{ rm.playerCount }} 人 · 房间 {{ rm.roomCode }}</text>
          </view>
          <view class="lan-room-go">加入 →</view>
        </view>
      </view>

      <view class="join-row">
        <input
          v-model="joinCode"
          class="code-input" aria-label="房间号"
          placeholder="输入 6 位房间号"
          :maxlength="12"
        />
        <view role="button" tabindex="0" class="ink-btn ink-btn-dark join-btn" hover-class="ink-btn-hover" @tap="onJoinRoom">
          {{ joining ? '加入中…' : '进房' }}
        </view>
      </view>
    </view>

    <!-- 历史对局列表 -->
    <view v-if="books.length > 0" class="history-section">
      <view class="sec-head">
        <text class="sec-title">{{ online ? '联机记录' : '本地记录' }}</text>
        <text class="sec-sub">{{ online ? '点击回到房间' : '仅保存在本机' }}</text>
      </view>
      <view class="history-list">
        <view role="button" tabindex="0"
          v-for="s in books"
          :key="s.id"
          class="hist-card"
          @tap="onOpenSession(s.id)"
        >
          <view class="hist-left">
            <view class="hist-title-row">
              <text class="hist-title">{{ s.archived ? '已归档 · ' : '' }}{{ s.title }}</text>
              <text v-if="s.roomCode && s.syncMode === 'lan'" class="room-tag room-tag-lan">📶 {{ s.roomCode }}</text>
              <text v-else-if="s.roomCode" class="room-tag">☁️ {{ s.roomCode }}</text>
            </view>
            <text class="hist-meta">
              {{ s.players.filter((p) => p.active).length }} 人 · {{ formatRelativeTime(s.updatedAt) }}
            </text>
          </view>
          <view class="hist-actions">
            <view role="button" tabindex="0" class="hist-del" @tap.stop="onDeleteSession(s.id)">删除</view>
          </view>
        </view>
      </view>
    </view>
      </view>
    </scroll-view>
    <ProfileSheet v-if="showWechatAuth" :starting="pendingAction !== 'profile'"
      @close="showWechatAuth = false" @saved="finishProfile" @skip="finishProfile" />
  </view>
</template>

<script setup lang="ts">
import ProfileSheet from '@/shared/components/ProfileSheet.vue';
import { computed, ref } from 'vue';
import { onHide, onShareAppMessage, onShow, onUnload } from '@dcloudio/uni-app';
import { useAppStore } from '@/shared/stores/app';
import { readStorage } from '@/shared/utils/storage';
import { triggerVibrate } from '@/shared/utils/audio';
import { safeNavigateBack } from '@/shared/utils/platform';
import { useScoreboardStore } from '../../store';
import { startLanRoomDiscovery } from '../../sync/lanUdp';
import type { DiscoveredLanRoom } from '../../sync/types';

const STEP_PRESETS = [
  { label: '1/5/10', values: [1, 5, 10] },
  { label: '1/2/5', values: [1, 2, 5] },
  { label: '10/50/100', values: [10, 50, 100] }
];

const appStore = useAppStore();
const store = useScoreboardStore();

const online = ref(true);
const books = computed(() => store.recentSessions.filter(s => Boolean(s.roomCode && s.syncMode !== 'local') === online.value));
const newForm = () => ({ title: '', initialScore: 0, customInitText: '' });
const forms = ref({ online: newForm(), local: newForm() });
const form = computed(() => online.value ? forms.value.online : forms.value.local);
const quickSteps = ref<number[]>([1, 5, 10]);
const joinCode = ref('');
const joining = ref(false);
const nearbyLanRooms = ref<DiscoveredLanRoom[]>([]);
let stopLanDiscovery: (() => void) | null = null;

type PendingStartAction = 'profile' | 'local' | 'lan' | 'cloud';
const showWechatAuth = ref(!store.currentRoom && !readStorage('playbox_profile_prompted_v1', false));
const pendingAction = ref<PendingStartAction>('profile');

onShow(() => {
  if (store.currentRoom) {
    uni.redirectTo({ url: '/packages/scoreboard/pages/board/index?id=' + encodeURIComponent(store.currentRoom.id) });
    return;
  }
  if (stopLanDiscovery) {
    stopLanDiscovery();
    stopLanDiscovery = null;
  }
  stopLanDiscovery = startLanRoomDiscovery((rooms) => {
    nearbyLanRooms.value = rooms;
  });
});

onHide(() => {
  if (stopLanDiscovery) {
    stopLanDiscovery();
    stopLanDiscovery = null;
  }
});

onUnload(() => {
  if (stopLanDiscovery) {
    stopLanDiscovery();
    stopLanDiscovery = null;
  }
});

const stepsKey = computed(() => quickSteps.value.join('/'));

function openWechatAuthModal(action: PendingStartAction) {
  pendingAction.value = action;
  showWechatAuth.value = true;
}

function finishProfile() {
  showWechatAuth.value = false;
  if (pendingAction.value !== 'profile') void runCreateAction(pendingAction.value);
}

function selectInitial(value: number) {
  form.value.customInitText = '';
  form.value.initialScore = value;
}

function onCustomInitBlur() {
  const num = Number(form.value.customInitText);
  if (Number.isFinite(num)) {
    form.value.initialScore = Math.round(num * 100) / 100;
  }
}

function onSelectSteps(values: number[]) {
  quickSteps.value = values.slice();
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function buildInput() {
  const hostName = appStore.nickname && appStore.nickname !== '我' ? appStore.nickname : '我';
  return {
    title: form.value.title.trim() || '朋友聚会计分',
    playerCount: 1,
    playerNames: [hostName],
    playerAvatars: [appStore.avatarUrl || ''],
    playerClientIds: [appStore.clientId],
    initialScore: form.value.initialScore,
    quickSteps: quickSteps.value
  };
}

let creating = false;
async function runCreateAction(mode: 'local' | 'lan' | 'cloud') {
  if (creating || joining.value || store.currentRoom) return;
  creating = true;
  try {
    await createGame(mode);
  } finally {
    creating = false;
  }
}

async function createGame(mode: 'local' | 'lan' | 'cloud') {
  if (mode === 'local') {
    const session = store.startNewSession(buildInput());
    triggerVibrate('tap', appStore.vibrateEnabled);
    openBoard(`id=${encodeURIComponent(session.id)}`);
    return;
  }

  if (mode === 'lan') {
    const session = store.startNewSession(buildInput());
    uni.showLoading({ title: '开启局域网房…' });
    const res = await store.enableLanRoom();
    uni.hideLoading();
    if (!res.ok) {
      uni.showModal({
        title: '无法开启局域网联机',
        content: res.message || '请在微信小程序真机中使用局域网联机，并确保好友连在同一 Wi-Fi 或热点下。',
        showCancel: false
      });
      return;
    }
    triggerVibrate('tap', appStore.vibrateEnabled);
    openBoard(`id=${encodeURIComponent(session.id)}`);
    return;
  }

  if (!store.isCloudConfigured) {
    // #ifdef H5
    uni.showModal({
      title: '联机房间服务暂未开启',
      content: '当前在线联机服务正在配置中，请先使用「本机单屏计分」。',
      showCancel: false
    });
    // #endif
    // #ifndef H5
    uni.showModal({
      title: '尚未配置跨网云同步',
      content: '请先在工具箱首页右上角「云同步配置」填入免费的支付宝云云函数 URL（或 MemFire）。若大家在同一 Wi-Fi/热点下，可直接点「📶 局域网开房」免配置免费联机！',
      showCancel: false
    });
    // #endif
    return;
  }
  const session = store.startNewSession(buildInput());
  uni.showLoading({ title: '正在创建房间…' });
  const res = await store.enableCloudRoom();
  uni.hideLoading();
  if (!res.ok) {
    uni.showToast({ title: res.message || '建房失败，已保留为本地对局', icon: 'none' });
  }
  openBoard(`id=${encodeURIComponent(session.id)}`);
}

function onCreateLocal() {
  void runCreateAction('local');
}

function onCreateLan() {
  if (!appStore.hasWechatProfile) {
    openWechatAuthModal('lan');
    return;
  }
  void runCreateAction('lan');
}

function onCreateCloud() {
  if (!store.isCloudConfigured) {
    void runCreateAction('cloud');
    return;
  }
  if (!appStore.hasWechatProfile) {
    openWechatAuthModal('cloud');
    return;
  }
  void runCreateAction('cloud');
}

async function onQuickJoinLan(code: string) {
  if (creating || joining.value || store.currentRoom) return;
  joining.value = true;
  uni.showLoading({ title: `连接局域网 ${code}…` });
  const res = await store.joinLanRoom(code);
  uni.hideLoading();
  joining.value = false;
  if (!res.ok || !res.sessionId) {
    uni.showToast({ title: res.message || '加入失败', icon: 'none' });
    return;
  }
  openBoard(`id=${encodeURIComponent(res.sessionId)}`);
}

async function onJoinRoom() {
  if (creating || joining.value || store.currentRoom) return;
  if (!joinCode.value.trim()) {
    uni.showToast({ title: '请输入房间号', icon: 'none' });
    return;
  }
  joining.value = true;
  const res = await store.joinRoomAuto(joinCode.value);
  joining.value = false;
  if (!res.ok || !res.sessionId) {
    uni.showToast({ title: res.message || '加入失败', icon: 'none' });
    return;
  }
  joinCode.value = '';
  openBoard(`claim=1&id=${encodeURIComponent(res.sessionId)}`);
}

function openBoard(query: string) {
  const url = '/packages/scoreboard/pages/board/index?' + query;
  if (store.currentRoom) uni.redirectTo({ url });
  else uni.navigateTo({ url });
}

function onOpenSession(id: string) {
  if (creating || joining.value || store.currentRoom) return;
  store.selectSession(id);
  triggerVibrate('tap', appStore.vibrateEnabled);
  openBoard(`id=${encodeURIComponent(id)}`);
}

function onDeleteSession(id: string) {
  uni.showModal({
    title: '删除对局记录',
    content: '确认从本地移除该对局记录吗？',
    confirmColor: '#BE123C',
    success(res) {
      if (res.confirm) {
        store.deleteSession(id);
      }
    }
  });
}

function formatRelativeTime(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}小时前`;
  return `${Math.floor(diffHr / 24)}天前`;
}

function onBackHub() {
  safeNavigateBack('/pages/hub/index', true);
}

onShareAppMessage(() => ({
  title: '全能聚会计分板 — 台球/麻将/扑克多人记分与一键结账！',
  path: '/packages/scoreboard/pages/lobby/index'
}));
</script>

<style scoped>
.lobby-page {
  height: 100vh;
  overflow: hidden;
  padding: calc(env(safe-area-inset-top) + 44px) 16px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* #ifdef H5 */
.lobby-page {
  height: 100dvh;
  padding-top: calc(env(safe-area-inset-top) + 14px);
}
/* #endif */

.top-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.lobby-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
  overflow: hidden;
}

.lobby-scroll-inner {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: calc(env(safe-area-inset-bottom) + 24px);
}

.back-btn {
  font-size: 15px;
  font-weight: 700;
  line-height: 44px;
  width: 64px;
}

.page-title {
  font-size: 18px;
  font-weight: 900;
}

.spacer {
  width: 64px;
}

.setup-card,
.join-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 0 2px 6px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}

.card-title {
  font-size: 16px;
  font-weight: 900;
}

.card-tip {
  font-size: 14px;
  margin-top: 6px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.title-input {
  height: 40px;
  padding: 0 12px;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
  background-color: #FFFBF0;
  font-size: 14px;
  font-weight: 800;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.block-label {
  font-size: 12px;
  font-weight: 800;
  color: #5C5E74;
}

.block-val {
  font-size: 13px;
  font-weight: 900;
  color: #1A1A2E;
}

.host-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 0;
}

.host-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.host-avatar {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  flex-shrink: 0;
}

.host-avatar-empty {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  background-color: #FFD233;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
}

.host-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.host-name {
  font-size: 14px;
  font-weight: 900;
  color: #1A1A2E;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.host-sub {
  font-size: 11px;
  font-weight: 600;
  color: #5C5E74;
}

.host-action {
  font-size: 14px;
  font-weight: 700;
  color: #484269;
  line-height: 44px;
  flex-shrink: 0;
}

.advanced-row {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.adv-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.init-chips {
  display: flex;
  gap: 6px;
}

.mini-chip {
  flex: 1;
  height: 44px;
  border: 1.5px solid #1A1A2E;
  border-radius: 9px;
  background-color: #FFFBF0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 800;
}

.mini-chip-on {
  background: #ffe799;
  border-width: 2px;
}

.mini-input {
  flex: 1;
  height: 44px;
  padding: 0 8px;
  border: 1.5px solid #1A1A2E;
  border-radius: 9px;
  background-color: #FFFFFF;
  font-size: 12px;
  font-weight: 800;
  text-align: center;
}

.start-actions-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 2px;
}

.btn-main-full {
  width: 100%;
  height: 44px;
  font-size: 15px;
}

.start-sync-row {
  display: flex;
  gap: 8px;
}

.btn-lan {
  flex: 1.05;
  height: 42px;
  font-size: 13px;
  background-color: #5EEAD4;
  color: #1A1A2E;
}

.btn-cloud {
  flex: 1;
  height: 44px;
  font-size: 13.5px;
}

.book-tabs {
  display: flex;
  flex-shrink: 0;
  border-bottom: 1px solid var(--paper-rule);
}
.book-tab {
  flex: 1;
  text-align: center;
  line-height: 44px;
  color: var(--ink-muted);
  font-size: 16px;
  font-weight: 700;
}
.book-tab.ink-btn-yellow, .book-tab.local-on {
  background: transparent;
  color: var(--ink);
  box-shadow: inset 0 -4px var(--ink);
}
.setup-intro { display: flex; align-items: center; justify-content: space-between; }
.mascot { width: 30%; height: 92px; flex: none; }
.setup-intro .card-title { font-size: 23px; }
.join-card, .history-section { border-top: 1px dashed var(--paper-rule); padding-top: 18px; }
.btn-main-full.local-on { background: var(--accent-yellow); }

.lan-nearby {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px;
  border-radius: 12px;
  border: 1.5px dashed #0D9488;
  background-color: #F0FDFA;
}

.lan-nearby-title {
  font-size: 11.5px;
  font-weight: 900;
  color: #0F766E;
}

.lan-room-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 2px solid #1A1A2E;
  background-color: #FFFFFF;
}

.lan-room-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lan-room-name {
  font-size: 13.5px;
  font-weight: 900;
  color: #1A1A2E;
}

.lan-room-sub {
  font-size: 11px;
  font-weight: 700;
  color: #5C5E74;
}

.lan-room-go {
  background-color: #5EEAD4;
  color: #1A1A2E;
  border: 1.5px solid #1A1A2E;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11.5px;
  font-weight: 900;
}

.join-row {
  display: flex;
  gap: 8px;
}

.code-input {
  flex: 1;
  height: 48px;
  padding: 0 12px;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
  background-color: #FFFBF0;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1px;
}

.join-btn {
  width: 82px;
  height: 42px;
  font-size: 14px;
}

.history-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.sec-title {
  font-size: 15px;
  font-weight: 900;
}

.sec-sub {
  font-size: 11px;
  font-weight: 700;
  color: #5C5E74;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.hist-card {
  padding: 6px 0;
  border-bottom: 1px solid var(--paper-rule);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.hist-left {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.hist-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.hist-title {
  font-size: 14.5px;
  font-weight: 900;
}

.room-tag {
  font-size: 10px;
  font-weight: 900;
  background-color: #D1FAE5;
  color: #065F46;
  border: 1px solid #1A1A2E;
  padding: 1px 6px;
  border-radius: 999px;
}

.room-tag-lan {
  background-color: #CCFBF1;
  color: #0F766E;
}

.hist-meta {
  font-size: 11.5px;
  font-weight: 600;
  color: #5C5E74;
}

.hist-del {
  font-size: 14px;
  color: #a12830;
  padding: 12px;
  flex: none;
}
.title-input, .mini-input, .code-input { min-width: 0; font-size: 16px; background: white; font-weight: 500; }
.title-input, .btn-main-full, .join-btn { height: 48px; font-size: 16px; }
.mini-chip, .host-name { font-size: 16px; }
.block-label { color: var(--ink); font-size: 15px; }
.host-sub, .sec-sub, .hist-meta { font-size: 13px; }
.hist-title { overflow-wrap: anywhere; }
.hist-title-row { flex-wrap: wrap; }
.hist-actions { flex-shrink: 0; }
</style>
