<template>
  <view class="lobby-page">
    <!-- 顶部栏（固定不随页面滚动） -->
    <view class="top-bar">
      <view class="back-btn" hover-class="ink-btn-hover" @tap="onBackHub">← 大厅</view>
      <text class="page-title">全能计分板</text>
      <view class="spacer"></view>
    </view>

    <!-- 中部可滚动内容区 -->
    <scroll-view class="lobby-scroll" scroll-y enhanced :show-scrollbar="false">
      <view class="lobby-scroll-inner">
        <!-- 新建对局卡片（无需选人数，开房后好友进房自动加入） -->
        <view class="ink-box setup-card">
      <view class="card-head">
        <text class="card-title">开一局新计分</text>
      </view>

      <!-- 对局标题 -->
      <input
        v-model="title"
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
              :class="{ 'mini-chip-on': initialScore === v }"
              @tap="initialScore = v"
            >
              {{ v }}
            </view>
            <input
              v-model="customInitText"
              class="mini-input"
              type="digit"
              placeholder="自定义"
              @blur="onCustomInitBlur"
            />
          </view>
        </view>
      </view>

      <!-- 开始按钮（主推联机开房，单机记分弱化为次按钮） -->
      <view class="start-actions-col">
        <!-- #ifdef H5 -->
        <view class="start-sync-row">
          <view class="ink-btn btn-local-muted" hover-class="ink-btn-hover" @tap="onCreateLocal">
            单机记分
          </view>
          <view
            class="ink-btn ink-btn-yellow btn-cloud-primary"
            hover-class="ink-btn-hover"
            @tap="onCreateCloud"
          >
            👥 创建联机房间
          </view>
        </view>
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
        <view class="ink-btn btn-local-muted-full" hover-class="ink-btn-hover" @tap="onCreateLocal">
          单机记分
        </view>
        <!-- #endif -->
      </view>
    </view>

    <!-- 加入好友房间 -->
    <view class="ink-box join-card">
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
    <view v-if="store.recentSessions.length > 0" class="history-section">
      <view class="sec-head">
        <text class="sec-title">最近对局</text>
        <text class="sec-sub">点击继续 · 断电不丢账</text>
      </view>
      <view class="history-list">
        <view
          v-for="s in store.recentSessions"
          :key="s.id"
          class="ink-box hist-card"
          @tap="onOpenSession(s.id)"
        >
          <view class="hist-left">
            <view class="hist-title-row">
              <text class="hist-title">{{ s.title }}</text>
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
    <!-- 头像昵称填写半屏弹窗 -->
    <view v-if="showWechatAuth" class="wx-sheet-mask" @tap="showWechatAuth = false">
      <view class="ink-box wx-sheet-card" @tap.stop>
        <!-- #ifdef MP-WEIXIN -->
        <view class="wx-sheet-head">
          <text class="wx-sheet-title">获取微信头像和昵称</text>
          <view class="wx-sheet-close" @tap="showWechatAuth = false">✕</view>
        </view>
        <text class="wx-sheet-desc">
          用于计分卡片展示与多人同步（调用微信官方头像/昵称组件，点击即可快捷选用）
        </text>

        <view class="wx-sheet-row">
          <text class="wx-row-label">头像</text>
          <button
            class="wx-choose-avatar-btn"
            open-type="chooseAvatar"
            @chooseavatar="onAuthChooseAvatar"
          >
            <image
              v-if="authAvatar"
              class="wx-choose-avatar-img"
              :src="authAvatar"
              mode="aspectFill"
            />
            <text v-else class="wx-choose-avatar-tip">点击选用微信头像</text>
          </button>
        </view>

        <view class="wx-sheet-row">
          <text class="wx-row-label">昵称</text>
          <input
            v-model="authNickname"
            class="wx-nick-input"
            type="nickname"
            placeholder="点此弹出微信昵称一键填入"
            :maxlength="12"
            @blur="onAuthNicknameBlur"
            @change="onAuthNicknameBlur"
          />
        </view>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view class="wx-sheet-head">
          <text class="wx-sheet-title">设置我的玩家名片</text>
          <view class="wx-sheet-close" @tap="showWechatAuth = false">✕</view>
        </view>
        <text class="wx-sheet-desc">
          用于计分卡片展示与多人联机同步，点击头像可随机换萌趣图标。
        </text>

        <view class="wx-sheet-row">
          <text class="wx-row-label">头像</text>
          <view class="wx-choose-avatar-btn" @tap="onCycleAuthAvatar">
            <image
              v-if="authAvatar"
              class="wx-choose-avatar-img"
              :src="authAvatar"
              mode="aspectFill"
            />
            <text v-else class="wx-choose-avatar-tip">点此换一个萌趣头像</text>
          </view>
        </view>

        <view class="wx-sheet-row">
          <text class="wx-row-label">昵称</text>
          <input
            v-model="authNickname"
            class="wx-nick-input"
            type="text"
            placeholder="输入你的昵称（如：大云）"
            :maxlength="12"
            @blur="onAuthNicknameBlur"
            @confirm="onAuthNicknameBlur"
          />
          <view class="wx-reroll-chip" hover-class="ink-btn-hover" @tap="onRerollAuthProfile">
            🎲 随机
          </view>
        </view>
        <!-- #endif -->

        <view class="wx-sheet-actions">
          <view class="ink-btn wx-btn-skip" hover-class="ink-btn-hover" @tap="onSkipWechatAuth">
            {{ pendingAction === 'profile' ? '取消' : '跳过直接开局' }}
          </view>
          <view class="ink-btn ink-btn-primary wx-btn-ok" hover-class="ink-btn-hover" @tap="onConfirmWechatAuth">
            {{ pendingAction === 'profile' ? '保存名片' : '确认并开局' }}
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onHide, onShareAppMessage, onShow, onUnload } from '@dcloudio/uni-app';
import { useAppStore } from '@/shared/stores/app';
import { triggerVibrate } from '@/shared/utils/audio';
import { generateRandomWebProfile, nextPresetAvatarUri } from '@/shared/utils/avatars';
import { safeNavigateBack } from '@/shared/utils/platform';
import { processWechatAvatar } from '@/shared/utils/wechatProfile';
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

const title = ref('');
const initialScore = ref(0);
const customInitText = ref('');
const quickSteps = ref<number[]>([1, 5, 10]);
const joinCode = ref('');
const joining = ref(false);
const nearbyLanRooms = ref<DiscoveredLanRoom[]>([]);
let stopLanDiscovery: (() => void) | null = null;

type PendingStartAction = 'profile' | 'local' | 'lan' | 'cloud';
const showWechatAuth = ref(false);
const pendingAction = ref<PendingStartAction>('profile');
const authNickname = ref('');
const authAvatar = ref('');

onShow(() => {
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
  authNickname.value = appStore.nickname === '我' ? '' : appStore.nickname;
  authAvatar.value = appStore.avatarUrl || '';
  showWechatAuth.value = true;
}

async function onAuthChooseAvatar(e: { detail?: { avatarUrl?: string } }) {
  const raw = e?.detail?.avatarUrl;
  if (!raw) return;
  const saved = await processWechatAvatar(raw);
  if (saved) {
    authAvatar.value = saved;
  }
}

function onAuthNicknameBlur(e: { detail?: { value?: string } }) {
  const val = (e?.detail?.value || '').trim();
  if (val) {
    authNickname.value = val;
  }
}

function onConfirmWechatAuth() {
  const cleanName = authNickname.value.trim();
  if (cleanName || authAvatar.value) {
    appStore.setProfile({
      nickname: cleanName || appStore.nickname,
      avatarUrl: authAvatar.value
    });
  }
  showWechatAuth.value = false;
  const next = pendingAction.value;
  if (next === 'profile') {
    uni.showToast({ title: '已保存微信头像与昵称', icon: 'success' });
    return;
  }
  void runCreateAction(next);
}

function onSkipWechatAuth() {
  showWechatAuth.value = false;
  const next = pendingAction.value;
  if (next !== 'profile') {
    void runCreateAction(next);
  }
}

function onCustomInitBlur() {
  const num = Number(customInitText.value);
  if (Number.isFinite(num)) {
    initialScore.value = Math.round(num * 100) / 100;
  }
}

function onSelectSteps(values: number[]) {
  quickSteps.value = values.slice();
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function buildInput() {
  const hostName = appStore.nickname && appStore.nickname !== '我' ? appStore.nickname : '我';
  return {
    title: title.value.trim() || '朋友聚会计分',
    playerCount: 1,
    playerNames: [hostName],
    playerAvatars: [appStore.avatarUrl || ''],
    playerClientIds: [appStore.clientId],
    initialScore: initialScore.value,
    quickSteps: quickSteps.value
  };
}

let creating = false;
async function runCreateAction(mode: 'local' | 'lan' | 'cloud') {
  if (creating) return;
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
    uni.navigateTo({
      url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(session.id)}`
    });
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
    uni.navigateTo({
      url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(session.id)}`
    });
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
  uni.navigateTo({
    url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(session.id)}`
  });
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
  if (joining.value) return;
  joining.value = true;
  uni.showLoading({ title: `连接局域网 ${code}…` });
  const res = await store.joinLanRoom(code);
  uni.hideLoading();
  joining.value = false;
  if (!res.ok || !res.sessionId) {
    uni.showToast({ title: res.message || '加入失败', icon: 'none' });
    return;
  }
  uni.navigateTo({
    url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(res.sessionId)}`
  });
}

async function onJoinRoom() {
  if (joining.value) return;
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
  uni.navigateTo({
      url: `/packages/scoreboard/pages/board/index?claim=1&id=${encodeURIComponent(res.sessionId)}`
  });
}

function onOpenSession(id: string) {
  store.selectSession(id);
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.navigateTo({
    url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(id)}`
  });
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

function onCycleAuthAvatar() {
  authAvatar.value = nextPresetAvatarUri(authAvatar.value);
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function onRerollAuthProfile() {
  const next = generateRandomWebProfile({
    nickname: authNickname.value,
    avatarUrl: authAvatar.value
  });
  authNickname.value = next.nickname;
  authAvatar.value = next.avatarUrl;
  triggerVibrate('tap', appStore.vibrateEnabled);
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

.wx-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  background-color: rgba(26, 26, 46, 0.6);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.wx-sheet-card {
  width: 100%;
  border-radius: 22px 22px 0 0;
  background-color: #FFFBF0;
  padding: 20px 18px calc(env(safe-area-inset-bottom) + 22px);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.wx-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.wx-sheet-title {
  font-size: 17px;
  font-weight: 900;
  color: #1A1A2E;
}

.wx-sheet-close {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
  background-color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 900;
}

.wx-sheet-desc {
  font-size: 12px;
  line-height: 1.5;
  color: #5C5E74;
  font-weight: 600;
}

.wx-sheet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 14px;
  border: 2px solid #1A1A2E;
  background-color: #FFFFFF;
}

.wx-row-label {
  font-size: 13.5px;
  font-weight: 900;
  color: #1A1A2E;
  width: 44px;
  flex-shrink: 0;
}

.wx-choose-avatar-btn {
  flex: 1;
  height: 48px;
  padding: 0 10px;
  margin: 0;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  line-height: 1;
}

.wx-choose-avatar-btn::after {
  border: none;
}

.wx-choose-avatar-img {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
}

.wx-choose-avatar-tip {
  font-size: 13px;
  font-weight: 800;
  color: #0F766E;
}

.wx-nick-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  font-size: 14px;
  font-weight: 800;
  text-align: right;
  color: #1A1A2E;
}

.wx-reroll-chip {
  padding: 6px 10px;
  border-radius: 999px;
  border: 1.5px solid #1A1A2E;
  background-color: #FFD233;
  font-size: 12px;
  font-weight: 900;
  color: #1A1A2E;
  flex-shrink: 0;
}

.wx-sheet-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

.wx-btn-skip {
  flex: 1;
  height: 44px;
  font-size: 13.5px;
}

.wx-btn-ok {
  flex: 1.4;
  height: 44px;
  font-size: 14.5px;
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

.btn-cloud-primary {
  flex: 1.45;
  height: 44px;
  font-size: 14.5px;
}

.btn-local-muted {
  flex: 0.85;
  height: 44px;
  font-size: 13px;
  background-color: #F4F1E8;
  color: #5C5E74;
}

.btn-local-muted-full {
  width: 100%;
  height: 40px;
  font-size: 13px;
  background-color: #F4F1E8;
  color: #5C5E74;
}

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
