<template>
  <view class="lobby-page">
    <!-- 顶部栏（固定不随页面滚动） -->
    <view class="top-bar">
      <view class="back-btn" hover-class="ink-btn-hover" @tap="onBackHub">← 大厅</view>
      <text class="page-title">全能计分板</text>
      <view class="spacer"></view>
    </view>

    <view class="book-tabs">
      <view class="ink-btn book-tab" :class="{ 'ink-btn-yellow': online }" @tap="online = true">联机房间</view>
      <view class="ink-btn book-tab" :class="{ 'local-on': !online }" @tap="online = false">本地账本</view>
    </view>
    <!-- 中部可滚动内容区 -->
    <scroll-view :key="String(online)" class="lobby-scroll" scroll-y enhanced :show-scrollbar="false">
      <view class="lobby-scroll-inner">
        <!-- 新建对局卡片（无需选人数，开房后好友进房自动加入） -->
        <view class="ink-box setup-card">
      <view class="card-head">
        <text class="card-title">{{ online ? '开一间联机房' : '新建本地账本' }}</text>
      </view>

      <!-- 对局标题 -->
      <input
        v-model="form.title"
        class="title-input"
        placeholder="对局名称（如：周五麻将局 / 桌游局）"
        :maxlength="16"
      />

      <!-- 房主微信名片条 -->
      <view class="host-card" hover-class="ink-btn-hover" @tap="openWechatAuthModal('profile')">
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
              {{ appStore.nickname && appStore.nickname !== '我' ? appStore.nickname : '点击设置你的玩家昵称' }}
            </text>
            <text class="host-sub">开局后将展示你的昵称与头像</text>
            <!-- #endif -->
          </view>
        </view>
        <text class="host-action">{{ appStore.hasWechatProfile ? '更换' : '获取 →' }}</text>
      </view>

      <!-- 初始分 -->
      <view class="advanced-row">
        <view class="adv-col">
          <text class="block-label">每人初始分</text>
          <view class="init-chips">
            <view
              v-for="v in [0, 100]"
              :key="v"
              class="mini-chip"
              :class="{ 'mini-chip-on': form.initialScore === v }"
              @tap="form.initialScore = v"
            >
              {{ v }}
            </view>
            <input
              v-model="form.customInitText"
              class="mini-input"
              type="digit"
              placeholder="自定义"
              @blur="onCustomInitBlur"
            />
          </view>
        </view>
      </view>

      <view v-if="!online" class="ink-btn btn-main-full local-on" @tap="onCreateLocal">开始本地记分</view>
      <view v-else class="start-actions-col">
        <!-- #ifdef H5 -->
        <view class="ink-btn ink-btn-yellow btn-main-full" @tap="onCreateCloud">创建联机房间</view>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <view class="start-sync-row">
          <view
            class="ink-btn btn-lan"
            hover-class="ink-btn-hover"
            @tap="onCreateLan"
          >
            📶 局域网开房 · ¥0
          </view>
          <view
            class="ink-btn ink-btn-yellow btn-cloud"
            hover-class="ink-btn-hover"
            @tap="onCreateCloud"
          >
            ☁️ 跨网云开房
          </view>
        </view>
        <!-- #endif -->
      </view>
    </view>

    <!-- 加入好友房间 -->
    <view v-if="online" class="ink-box join-card">
      <view class="card-head">
        <text class="card-title">加入好友房间</text>
        <!-- #ifdef H5 -->
        <text class="card-tip">输入 6 位房间号，或直接点好友分享的链接</text>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <text class="card-tip">
          {{ store.isCloudConfigured ? `${store.cloudProviderLabel} + 局域网` : '支持同 Wi-Fi 局域网免配置直连' }}
        </text>
        <!-- #endif -->
      </view>

      <!-- 附近同 Wi-Fi 自动发现的局域网房间 -->
      <view v-if="nearbyLanRooms.length > 0" class="lan-nearby">
        <text class="lan-nearby-title">📶 发现同 Wi-Fi / 热点下的房间（点此秒进）</text>
        <view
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
          class="code-input"
          placeholder="输入 6 位房间号"
          :maxlength="12"
        />
        <view class="ink-btn ink-btn-dark join-btn" hover-class="ink-btn-hover" @tap="onJoinRoom">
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
        <view
          v-for="s in books"
          :key="s.id"
          class="ink-box hist-card"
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
            <view class="hist-del" @tap.stop="onDeleteSession(s.id)">删</view>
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
  padding: 6px 12px;
  border-radius: 10px;
  border: 2px solid #1A1A2E;
  background-color: #FFFFFF;
  box-shadow: 0 2px 0 #1A1A2E;
  font-size: 12.5px;
  font-weight: 800;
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
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.card-title {
  font-size: 16px;
  font-weight: 900;
}

.card-tip {
  font-size: 11px;
  font-weight: 700;
  color: #5C5E74;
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
  padding: 10px 12px;
  border-radius: 14px;
  border: 2px solid #1A1A2E;
  background-color: #FFFBF0;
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
  font-size: 12px;
  font-weight: 900;
  color: #0F766E;
  background-color: #CCFBF1;
  border: 1.5px solid #1A1A2E;
  padding: 4px 10px;
  border-radius: 999px;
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
  height: 32px;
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
  background-color: #5EEAD4;
}

.mini-input {
  flex: 1;
  height: 32px;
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
  gap: 10px;
  flex-shrink: 0;
}
.book-tab {
  flex: 1;
  height: 42px;
  font-size: 15px;
}
.local-on { background-color: #8ae5c1; }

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
  height: 42px;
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
  padding: 12px 14px;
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
  padding: 5px 10px;
  border-radius: 8px;
  border: 1.5px solid #1A1A2E;
  background-color: #FFE4E6;
  color: #BE123C;
  font-size: 11.5px;
  font-weight: 800;
}
</style>
