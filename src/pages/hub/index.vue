<template>
  <view class="hub-page">
    <ProfileSheet v-if="editingProfile" :welcome="welcome" @close="closeProfile" @saved="closeProfile" />
    <FeedbackSheet v-if="showFeedback" @close="showFeedback = false" />
    <!-- 顶部品牌栏与紧凑工具按钮（单屏直达核心工具） -->
    <view class="hub-header">
      <view class="brand-wrap">
        <view class="brand-badge" @longpress="openDiagnostics">DAYUN PLAYBOX</view>
        <text class="brand-name">大云的百宝箱</text>
        <text class="brand-desc">朋友线下聚会神器 · 开局即玩</text>
      </view>
      <view class="header-right">
        <view v-if="!isCharadesOnly" class="profile-pill" @tap="editingProfile = true">
          <image v-if="appStore.avatarUrl" :src="appStore.avatarUrl" mode="aspectFill" />
          <text>{{ appStore.nickname === '我' ? '我的名片' : appStore.nickname }}</text> ✎
        </view>
        <view class="header-icons">
          <button class="ink-btn feedback-btn" hover-class="ink-btn-hover" @tap="showFeedback = true">
            问题反馈
          </button>
          <view
            class="icon-toggle"
            :class="{ 'icon-toggle-on': appStore.soundEnabled }"
            hover-class="ink-btn-hover"
            @tap="onToggleSound"
          >
            {{ appStore.soundEnabled ? '🔊' : '🔇' }}
          </view>
          <view
            class="icon-toggle"
            :class="{ 'icon-toggle-on': appStore.vibrateEnabled }"
            hover-class="ink-btn-hover"
            @tap="onToggleVibrate"
          >
            {{ appStore.vibrateEnabled ? '📳' : '🔕' }}
          </view>
        </view>
        <!-- #ifdef MP-WEIXIN -->
        <view
          v-if="!isCharadesOnly && !cloudConfigured"
          class="cloud-pill"
          hover-class="ink-btn-hover"
          @tap="openCloudModal"
        >
          <view class="dot dot-off"></view>
          <text class="cloud-pill-txt">{{ cloudPillText }}</text>
        </view>
        <!-- #endif -->
      </view>
    </view>

    <!-- 中部可滚动内容区（仅内容超出时内部滚动，不拉动整页） -->
    <scroll-view class="hub-scroll" scroll-y enhanced :show-scrollbar="false">
      <view class="hub-scroll-inner">
        <!-- 快速续局横幅（存在最近计分对局时展示） -->
        <view
          v-if="!isCharadesOnly && latestSession"
          class="ink-box resume-card"
          hover-class="ink-btn-hover"
          @tap="onResumeLatest"
        >
          <view class="resume-left">
            <view class="resume-tag">{{ latestSession.roomCode ? '回到联机房间' : '继续本地账本' }}</view>
            <text class="resume-title">{{ latestSession.title }}</text>
            <text class="resume-meta">
              {{ activePlayerCount(latestSession) }} 人参与
              {{ latestSession.roomCode ? ` · 房间 ${latestSession.roomCode}` : ' · 本地存档' }}
            </text>
          </view>
          <view class="resume-go">继续 →</view>
        </view>

        <!-- 核心工具卡片列表（由 src/config/tools.ts 插件化驱动） -->
        <view class="tool-list">
          <view
            v-for="tool in tools"
            :key="tool.id"
            class="tool-card"
            :style="{ backgroundColor: tool.accentColor }"
            hover-class="ink-btn-hover"
            @tap="onOpenTool(tool.entryPath)"
          >
            <view class="tool-top">
              <view class="tool-icon-box">{{ tool.emoji }}</view>
              <view v-if="tool.badge" class="tool-badge">{{ tool.badge }}</view>
            </view>
            <text class="tool-name">{{ tool.name }}</text>
            <text class="tool-tagline">{{ tool.tagline }}</text>
            <text class="tool-desc">{{ tool.description }}</text>
          </view>
        </view>
      </view>
    </scroll-view>

    <!-- #ifdef H5 -->
    <!-- 非阻断轻量悬浮指引（仅不支持原生弹窗的浏览器点击时浮现，6秒自动消失，不遮挡操作） -->
    <view v-if="shortcutTipText" class="shortcut-float-tip" @tap="shortcutTipText = ''">
      <text class="shortcut-float-txt">{{ shortcutTipText }}</text>
      <text class="shortcut-float-x">✕</text>
    </view>

    <!-- 网页版底部固定操作区（始终保留在下方：创建桌面快捷方式 + Android 安装包下载） -->
    <view v-if="isWebBrowser" class="web-footer">
      <view
        class="ink-btn shortcut-btn"
        hover-class="ink-btn-hover"
        @tap="onTriggerPwaInstall"
      >
        📲 添加桌面快捷方式
      </view>
      <view
        class="ink-btn apk-footer-btn"
        hover-class="ink-btn-hover"
        @tap="onOpenDownloadPage"
      >
        📱 Android 安装包 ↗
      </view>
    </view>
    <!-- #endif -->

    <!-- 跨网云同步配置弹窗（支持 uniCloud 支付宝云免费版、微信云开发 & Supabase/MemFire） -->
    <view v-if="showCloudModal" class="modal-mask" @tap="showCloudModal = false">
      <view class="ink-box modal-card" @tap.stop>
        <text class="modal-title">跨网云同步配置</text>
        <text class="modal-desc">
          网页版推荐直接配置 Supabase（免备案、实时同步）；微信小程序推荐微信云开发或支付宝云。
        </text>

        <!-- 服务商切换 -->
        <view class="provider-tabs">
          <view
            class="provider-tab"
            :class="{ 'provider-tab-on': cloudForm.provider === 'unicloud' }"
            @tap="cloudForm.provider = 'unicloud'"
          >
            支付宝云
          </view>
          <view
            class="provider-tab"
            :class="{ 'provider-tab-on': cloudForm.provider === 'wxcloud' }"
            @tap="cloudForm.provider = 'wxcloud'"
          >
            微信云开发
          </view>
          <view
            class="provider-tab"
            :class="{ 'provider-tab-on': cloudForm.provider === 'memfire' }"
            @tap="cloudForm.provider = 'memfire'"
          >
            Supabase
          </view>
        </view>

        <!-- 支付宝云配置 -->
        <block v-if="cloudForm.provider === 'unicloud'">
          <view class="field-group">
            <text class="field-label">云函数 URL（URL化地址，需配进小程序合法域名）</text>
            <input
              v-model="cloudForm.unicloudEndpoint"
              class="field-input"
              placeholder="https://xxx.api-hz.cloudbasefunction.cn/score-sync"
            />
          </view>
          <view class="field-group">
            <text class="field-label">同步口令（可选，与云函数一致防被刷额度）</text>
            <input
              v-model="cloudForm.unicloudToken"
              class="field-input"
              placeholder="未设置口令可留空"
            />
          </view>
          <view class="field-group">
            <text class="field-label">省额度同步策略（写入即时同步 + 闲置自动降频）</text>
            <view class="poll-chips">
              <view
                v-for="opt in POLL_PRESETS"
                :key="opt.sec"
                class="poll-chip"
                :class="{ 'poll-chip-on': cloudForm.pollIntervalSec === opt.sec }"
                @tap="cloudForm.pollIntervalSec = opt.sec"
              >
                {{ opt.label }}
              </view>
            </view>
          </view>
        </block>

        <!-- 微信云开发配置 -->
        <block v-else-if="cloudForm.provider === 'wxcloud'">
          <view class="field-group">
            <text class="field-label">云开发环境 ID（免配合法域名 · 原生 watch 实时推送）</text>
            <input
              v-model="cloudForm.wxcloudEnvId"
              class="field-input"
              placeholder="例如 cloud1-xxxxxxxx"
            />
          </view>
          <text class="modal-desc">
            只需在微信开发者工具「云开发」新建集合 score_rooms，并将安全规则设为 {"read": true, "write": true}，无需写云函数、无需备案域名。
          </text>
        </block>

        <!-- Supabase / MemFire 配置 -->
        <block v-else>
          <view class="field-group">
            <text class="field-label">项目 URL（支持原版 Supabase 或 MemFire Cloud）</text>
            <input
              v-model="cloudForm.memfireUrl"
              class="field-input"
              placeholder="https://xxxxx.supabase.co"
            />
          </view>
          <view class="field-group">
            <text class="field-label">Anon Key（公钥）</text>
            <textarea
              v-model="cloudForm.memfireAnonKey"
              class="field-textarea"
              placeholder="粘贴控制台的 anon public key"
              :maxlength="512"
            />
          </view>
          <text class="modal-desc">
            浏览器 H5 / Android App 可直接连接海外原版 Supabase（免微信域名白名单），建表 SQL 见项目 docs/memfire_setup.sql。
          </text>
        </block>

        <view class="modal-actions">
          <view
            class="ink-btn modal-btn"
            hover-class="ink-btn-hover"
            @tap="onTestCloudConnection"
          >
            {{ testingCloud ? '测试中…' : '测试连接' }}
          </view>
          <view class="ink-btn ink-btn-primary modal-btn-ok" hover-class="ink-btn-hover" @tap="onSaveCloudConfig">
            保存配置
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { showDiagnostics } from '@/shared/utils/diagnostics';
import { computed, reactive, ref } from 'vue';
import { onLoad, onShareAppMessage, onShow } from '@dcloudio/uni-app';
import { IS_CHARADES_ONLY_RELEASE, TOOL_REGISTRY } from '@/config/tools';
import ProfileSheet from '@/shared/components/ProfileSheet.vue';
import FeedbackSheet from '@/shared/components/FeedbackSheet.vue';
import { useAppStore } from '@/shared/stores/app';
import { playSound, triggerVibrate } from '@/shared/utils/audio';
import {
  isH5Browser,
  isIOSBrowser,
  isStandalonePWA,
  lockScreenOrientation
} from '@/shared/utils/platform';
import { getBrandShortcutGuide } from '@/shared/utils/pwaGuide';
import { readStorage } from '@/shared/utils/storage';
import {
  getActiveCloudProviderLabel,
  getCloudSyncConfig,
  isCloudSyncConfigured,
  saveCloudSyncConfig,
  type CloudProvider
} from '@/shared/utils/cloudConfig';
import { testMemfireConnection } from '@/packages/scoreboard/sync/memfire';
import { testUniCloudEndpoint } from '@/packages/scoreboard/sync/unicloud';
import { testWxCloudConnection } from '@/packages/scoreboard/sync/wxcloud';
import type { ScoreSession } from '@/packages/scoreboard/types';
import { scorebooksKey, activeScorebookKey } from '@/packages/scoreboard/scorebooks';

const POLL_PRESETS = [
  { sec: 12, label: '12秒·推荐' },
  { sec: 6, label: '6秒·灵敏' },
  { sec: 20, label: '20秒·超省' },
  { sec: 0, label: '仅手动' }
];

const appStore = useAppStore();
const editingProfile = ref(false);
const showFeedback = ref(false);
const welcome = ref(false);
function closeProfile() {
  welcome.value = false;
  editingProfile.value = false;
}
const isCharadesOnly = IS_CHARADES_ONLY_RELEASE;
const tools = TOOL_REGISTRY.filter((t) => t.enabled);

type DeferredInstallPrompt = {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

const isWebBrowser = ref(isH5Browser());
const isIosWeb = ref(isIOSBrowser());
const isAlreadyStandalone = ref(isStandalonePWA());
const canPromptInstall = ref(false);
const shortcutTipText = ref('');
let shortcutTipTimer: ReturnType<typeof setTimeout> | null = null;

function showNonBlockingShortcutTip(text: string) {
  shortcutTipText.value = text;
  if (shortcutTipTimer) clearTimeout(shortcutTipTimer);
  shortcutTipTimer = setTimeout(() => {
    shortcutTipText.value = '';
    shortcutTipTimer = null;
  }, 6000);
}

function getGlobalInstallPrompt(): DeferredInstallPrompt | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __playboxDeferredInstallPrompt?: DeferredInstallPrompt | null };
  return w.__playboxDeferredInstallPrompt || null;
}

function setGlobalInstallPrompt(val: DeferredInstallPrompt | null) {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { __playboxDeferredInstallPrompt?: DeferredInstallPrompt | null };
  w.__playboxDeferredInstallPrompt = val;
}

// #ifdef H5
if (isH5Browser() && typeof window !== 'undefined') {
  isAlreadyStandalone.value = isStandalonePWA();
  if (getGlobalInstallPrompt()) {
    canPromptInstall.value = true;
  }
  window.addEventListener('playbox:pwa-ready', () => {
    canPromptInstall.value = Boolean(getGlobalInstallPrompt());
  });
  window.addEventListener('playbox:pwa-installed', () => {
    canPromptInstall.value = false;
  });
}
// #endif

const latestSession = ref<ScoreSession | null>(null);
const cloudConfigured = ref(false);
const cloudPillText = ref('云同步');
const showCloudModal = ref(false);
const testingCloud = ref(false);
const cloudForm = reactive<{
  provider: CloudProvider;
  unicloudEndpoint: string;
  unicloudToken: string;
  pollIntervalSec: number;
  wxcloudEnvId: string;
  memfireUrl: string;
  memfireAnonKey: string;
}>({
  provider: 'unicloud',
  unicloudEndpoint: '',
  unicloudToken: '',
  pollIntervalSec: 12,
  wxcloudEnvId: '',
  memfireUrl: '',
  memfireAnonKey: ''
});

function openDiagnostics() {
  if (!import.meta.env.DEV) return;
  const cfg = getCloudSyncConfig();
  const probe = cfg.memfireUrl && cfg.memfireAnonKey
    ? () => testMemfireConnection(cfg.memfireUrl, cfg.memfireAnonKey)
    : undefined;
  showDiagnostics(probe);
}

function refreshState() {
  const sessions = readStorage<ScoreSession[]>(scorebooksKey, []);
  if (Array.isArray(sessions) && sessions.length > 0) {
    const activeId = readStorage<string | null>(activeScorebookKey, null);
    latestSession.value = sessions.find(s => s?.id && s.id === activeId && Array.isArray(s.players) && Array.isArray(s.events)) || null;
  } else {
    latestSession.value = null;
  }
  const cfg = getCloudSyncConfig();
  cloudConfigured.value = isCloudSyncConfigured(cfg);
  cloudPillText.value = cloudConfigured.value ? getActiveCloudProviderLabel(cfg) : '云同步';
}

/**
 * 支持分享直达链接：https://.../?room=849201 或 ?r=849201 或 ?snapshot=...
 * 打开网页直接落入对应计分房间，免去手输房间号
 */
function handleIncomingRoomInvite(options?: Record<string, unknown>) {
  if (isCharadesOnly) return;
  let room = String(options?.room || options?.r || options?.roomCode || '').trim();
  let syncMode = String(options?.syncMode || '').trim();
  let snapshot = String(options?.snapshot || '').trim();

  // #ifdef H5
  if (typeof window !== 'undefined' && window.location.search) {
    const params = new URLSearchParams(window.location.search);
    if (!room) {
      room = (params.get('room') || params.get('r') || params.get('roomCode') || '').trim();
    }
    if (!syncMode) {
      syncMode = (params.get('syncMode') || '').trim();
    }
    if (!snapshot) {
      snapshot = (params.get('snapshot') || '').trim();
    }
    if (room || snapshot) {
      // 清理地址栏查询参数，避免从计分板点返回大厅时重复跳转
      params.delete('room');
      params.delete('r');
      params.delete('roomCode');
      params.delete('syncMode');
      params.delete('snapshot');
      const rest = params.toString();
      const nextUrl = `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`;
      try {
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // ignore
      }
    }
  }
  // #endif

  if (room) {
    const query: string[] = [`roomCode=${encodeURIComponent(room)}`];
    if (syncMode === 'cloud' || syncMode === 'lan') {
      query.push(`syncMode=${syncMode}`);
    }
    if (snapshot) {
      query.push(`snapshot=${encodeURIComponent(snapshot)}`);
    }
    uni.navigateTo({
      url: `/packages/scoreboard/pages/board/index?${query.join('&')}`
    });
    return true;
  }

  if (snapshot) {
    uni.navigateTo({
      url: `/packages/scoreboard/pages/board/index?snapshot=${encodeURIComponent(snapshot)}`
    });
    return true;
  }
}

onLoad((options) => {
  const invited = handleIncomingRoomInvite(options as Record<string, unknown> | undefined);
  if (!invited && !isCharadesOnly && !readStorage('playbox_profile_prompted_v1', false)) {
    welcome.value = true;
    editingProfile.value = true;
  }
});

onShow(() => {
  lockScreenOrientation('portrait');
  refreshState();
});

const activePlayerCount = computed(() => (s: ScoreSession) => s.players.filter((p) => p.active).length);

function onOpenTool(path: string) {
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.navigateTo({ url: path });
}

function onResumeLatest() {
  if (!latestSession.value) return;
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.navigateTo({
    url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(latestSession.value.id)}`
  });
}

function onOpenDownloadPage() {
  // #ifdef H5
  if (typeof window !== 'undefined') {
    window.location.href = './download/';
  }
  // #endif
}

async function onTriggerPwaInstall() {
  const promptEvent = getGlobalInstallPrompt();
  if (promptEvent) {
    shortcutTipText.value = '';
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
      setGlobalInstallPrompt(null);
      canPromptInstall.value = false;
      return;
    } catch {
      // fallback to lightweight non-blocking hint below
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const guide = getBrandShortcutGuide(ua, isIosWeb.value);
  const compactTip = guide.content.split('\n\n')[0].replace(/\n/g, ' ');
  showNonBlockingShortcutTip(compactTip);
}

function onToggleSound() {
  const next = !appStore.soundEnabled;
  appStore.setSoundEnabled(next);
  if (next) playSound('countdown', true);
  uni.showToast({ title: next ? '音效已开启' : '音效已关闭', icon: 'none', duration: 900 });
}

function onToggleVibrate() {
  const next = !appStore.vibrateEnabled;
  appStore.setVibrateEnabled(next);
  triggerVibrate('tap', next);
  uni.showToast({ title: next ? '震动已开启' : '震动已关闭', icon: 'none', duration: 900 });
}

function openCloudModal() {
  const cfg = getCloudSyncConfig();
  cloudForm.provider = cfg.provider;
  cloudForm.unicloudEndpoint = cfg.unicloudEndpoint;
  cloudForm.unicloudToken = cfg.unicloudToken;
  cloudForm.pollIntervalSec = cfg.pollIntervalSec;
  cloudForm.wxcloudEnvId = cfg.wxcloudEnvId;
  cloudForm.memfireUrl = cfg.memfireUrl;
  cloudForm.memfireAnonKey = cfg.memfireAnonKey;
  showCloudModal.value = true;
}

async function onTestCloudConnection() {
  if (testingCloud.value) return;
  testingCloud.value = true;
  const res =
    cloudForm.provider === 'wxcloud'
      ? await testWxCloudConnection(cloudForm.wxcloudEnvId)
      : cloudForm.provider === 'memfire'
        ? await testMemfireConnection(cloudForm.memfireUrl, cloudForm.memfireAnonKey)
        : await testUniCloudEndpoint(cloudForm.unicloudEndpoint, cloudForm.unicloudToken);
  testingCloud.value = false;
  uni.showToast({
    title: res.message,
    icon: res.ok ? 'success' : 'none',
    duration: 2400
  });
}

function onSaveCloudConfig() {
  saveCloudSyncConfig({
    provider: cloudForm.provider,
    unicloudEndpoint: cloudForm.unicloudEndpoint,
    unicloudToken: cloudForm.unicloudToken,
    pollIntervalSec: cloudForm.pollIntervalSec,
    wxcloudEnvId: cloudForm.wxcloudEnvId,
    memfireUrl: cloudForm.memfireUrl,
    memfireAnonKey: cloudForm.memfireAnonKey
  });
  refreshState();
  showCloudModal.value = false;
  const providerToast =
    cloudForm.provider === 'wxcloud'
      ? '已启用微信云开发实时同步'
      : cloudForm.provider === 'unicloud'
        ? '已启用支付宝云省额度同步'
        : '已启用 Supabase / MemFire 同步';
  uni.showToast({
    title: cloudConfigured.value ? providerToast : '已切换为纯本地 / 局域网模式',
    icon: 'none'
  });
}

onShareAppMessage(() => ({
  title: isCharadesOnly
    ? '大云的百宝箱 · 聚会破冰神器「比划词卡」，手机举头顶来一局！'
    : '大云的百宝箱 — 朋友线下聚会记分 + 比划词卡神器！',
  path: '/pages/hub/index'
}));
</script>

<style scoped>
.hub-page {
  height: 100vh;
  overflow: hidden;
  padding: calc(env(safe-area-inset-top) + 44px) 18px calc(env(safe-area-inset-bottom) + 16px);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hub-header {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.hub-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
  overflow: hidden;
}

.hub-scroll-inner {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: 6px;
}

.brand-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.brand-badge {
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  align-self: flex-start;
  background-color: #1A1A2E;
  color: #FFD233;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1px;
  padding: 2px 8px;
  border-radius: 999px;
  margin-bottom: 5px;
}

.brand-name {
  font-size: 26px;
  font-weight: 900;
  line-height: 1.1;
  color: #1A1A2E;
}

.brand-desc {
  margin-top: 4px;
  font-size: 12px;
  font-weight: 700;
  color: #5C5E74;
}

.header-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 7px;
  flex-shrink: 0;
  margin-top: 22px;
}

.profile-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 4px;
  border-radius: 20px;
  border: 2px solid var(--ink);
  background: white;
  font-size: 13px;
  font-weight: 800;
}
.profile-pill image { width: 26px; height: 26px; border-radius: 50%; }
.profile-pill text { max-width: 7em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.header-icons {
  display: flex;
  align-items: center;
  gap: 6px;
}

.icon-toggle {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: 2px solid #1A1A2E;
  box-shadow: 0 2px 0 #1A1A2E;
  background-color: #F4F1E8;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
}

.icon-toggle-on {
  background-color: #D1FAE5;
}

.feedback-btn {
  height: 32px;
  padding: 0 7px;
  border-radius: 10px;
  box-shadow: 0 2px 0 var(--ink);
  font-size: 12px;
  background: #FEF3C7;
}

@media (max-width: 355px) {
  .brand-name { font-size: 21px; }
  .brand-desc { font-size: 10px; }
  .header-icons { gap: 4px; }
  .feedback-btn { padding: 0 5px; }
}

.cloud-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 2px solid #1A1A2E;
  border-radius: 999px;
  background-color: #FFFFFF;
  box-shadow: 0 2px 0 #1A1A2E;
  flex-shrink: 0;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
}

.dot-on {
  background-color: #12B872;
}

.dot-off {
  background-color: #CBD5E1;
}

.cloud-pill-txt {
  font-size: 11px;
  font-weight: 800;
}

.resume-card {
  padding: 13px 15px;
  background-color: #1A1A2E;
  color: #FFFBF0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.resume-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.resume-tag {
  font-size: 10.5px;
  font-weight: 900;
  color: #FFD233;
}

.resume-title {
  font-size: 15.5px;
  font-weight: 900;
  color: #FFFFFF;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resume-meta {
  font-size: 11.5px;
  font-weight: 600;
  color: rgba(255, 251, 240, 0.78);
}

.resume-go {
  background-color: #FFD233;
  color: #1A1A2E;
  font-size: 12.5px;
  font-weight: 900;
  padding: 7px 14px;
  border-radius: 999px;
  flex-shrink: 0;
}

.tool-list {
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.tool-card {
  border: 2.5px solid #1A1A2E;
  border-radius: 20px;
  box-shadow: 0 4px 0 #1A1A2E;
  padding: 16px 17px 15px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.tool-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 3px;
}

.tool-icon-box {
  width: 44px;
  height: 44px;
  border-radius: 13px;
  background-color: rgba(255, 255, 255, 0.85);
  border: 2px solid #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
}

.tool-badge {
  background-color: #1A1A2E;
  color: #FFFBF0;
  font-size: 11px;
  font-weight: 900;
  padding: 4px 11px;
  border-radius: 999px;
}

.tool-name {
  font-size: 20px;
  font-weight: 900;
  color: #1A1A2E;
}

.tool-tagline {
  font-size: 12.5px;
  font-weight: 800;
  color: rgba(26, 26, 46, 0.82);
}

.tool-desc {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
  color: rgba(26, 26, 46, 0.72);
}

.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  background-color: rgba(26, 26, 46, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.modal-card {
  width: 100%;
  max-width: 360px;
  background-color: #FFFBF0;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.modal-title {
  font-size: 17px;
  font-weight: 900;
}

.modal-desc {
  font-size: 12px;
  line-height: 1.5;
  color: #5C5E74;
  font-weight: 600;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 800;
  color: #1A1A2E;
}

.field-input {
  height: 38px;
  padding: 0 10px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #FFFFFF;
  font-size: 12.5px;
}

.field-textarea {
  width: 100%;
  height: 76px;
  padding: 8px 10px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #FFFFFF;
  font-size: 12px;
}

.provider-tabs {
  display: flex;
  gap: 8px;
}

.provider-tab {
  flex: 1;
  text-align: center;
  padding: 8px 6px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #F4F1E8;
  font-size: 12px;
  font-weight: 800;
  color: #5C5E74;
}

.provider-tab-on {
  background-color: #FFD233;
  color: #1A1A2E;
}

.poll-chips {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.poll-chip {
  text-align: center;
  padding: 7px 6px;
  border: 1.5px solid #1A1A2E;
  border-radius: 9px;
  background-color: #FFFFFF;
  font-size: 11.5px;
  font-weight: 800;
  color: #5C5E74;
}

.poll-chip-on {
  background-color: #5EEAD4;
  color: #1A1A2E;
}

.modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

.modal-btn {
  flex: 1;
  height: 40px;
  font-size: 13.5px;
}

.modal-btn-ok {
  flex: 1.4;
  height: 40px;
  font-size: 13.5px;
}

/* #ifdef H5 */
.hub-page {
  height: 100dvh;
  padding-top: calc(env(safe-area-inset-top) + 16px);
}

.header-right {
  margin-top: 2px;
}

.web-footer {
  flex-shrink: 0;
  padding-top: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.shortcut-float-tip {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1.5px solid #1A1A2E;
  background-color: #1A1A2E;
  color: #FFFBF0;
}

.shortcut-float-txt {
  flex: 1;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.4;
  color: #FFFBF0;
}

.shortcut-float-x {
  font-size: 12px;
  font-weight: 900;
  color: #FFD233;
  padding: 2px 4px;
  flex-shrink: 0;
}

.shortcut-btn {
  flex: 1.15;
  height: 40px;
  background-color: #FEF3C7;
  color: #1A1A2E;
  font-size: 12.5px;
}

.apk-footer-btn {
  flex: 1;
  height: 40px;
  background-color: #F4F1E8;
  color: #5C5E74;
  font-size: 12px;
}
/* #endif */
</style>
