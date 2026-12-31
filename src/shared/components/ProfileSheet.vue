<template>
  <view class="wx-sheet-mask" @tap="emit('close')">
    <view role="dialog" aria-modal="true" aria-labelledby="profile-title" class="ink-box wx-sheet-card" @tap.stop>
      <!-- #ifdef MP-WEIXIN -->
      <view class="wx-sheet-head">
        <text id="profile-title" class="wx-sheet-title">{{ heading || '获取微信头像和昵称' }}</text>
        <view role="button" tabindex="0" class="wx-sheet-close" aria-label="关闭名片" @tap="emit('close')">✕</view>
      </view>
      <text class="wx-sheet-desc">{{ inviteDescription || '计分板和谁是卧底共用本机名片。保存后用于下次入座。' }}</text>

      <view class="wx-sheet-row">
        <text class="wx-row-label">头像</text>
        <button class="wx-choose-avatar-btn" aria-label="更换头像" open-type="chooseAvatar" @chooseavatar="onAuthChooseAvatar">
          <image v-if="authAvatar" class="wx-choose-avatar-img" :src="authAvatar" mode="aspectFill" />
          <text v-else class="wx-choose-avatar-tip">点击选用微信头像</text>
        </button>
      </view>

      <view class="wx-sheet-row">
        <text class="wx-row-label">昵称</text>
        <input
          v-model="authNickname"
          class="wx-nick-input" aria-label="昵称"
          type="nickname"
          placeholder="点此弹出微信昵称一键填入"
          :maxlength="NICKNAME_LIMIT"
          @blur="onAuthNicknameBlur"
          @change="onAuthNicknameBlur"
        />
      </view>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <view class="wx-sheet-head">
        <text id="profile-title" class="wx-sheet-title">{{ heading || '设置我的玩家名片' }}</text>
        <view role="button" tabindex="0" class="wx-sheet-close" aria-label="关闭名片" @tap="emit('close')">✕</view>
      </view>
      <text class="wx-sheet-desc">
        {{ inviteDescription || '计分板和谁是卧底共用这张名片。轻点头像换图，下次入座时生效。' }}
      </text>

      <view class="wx-sheet-row">
        <text class="wx-row-label">头像</text>
        <view role="button" tabindex="0" class="wx-choose-avatar-btn" aria-label="更换头像" @tap="onCycleAuthAvatar">
          <image v-if="authAvatar" class="wx-choose-avatar-img" :src="authAvatar" mode="aspectFill" />
          <text v-else class="wx-choose-avatar-tip">点此换一个萌趣头像</text>
        </view>
      </view>

      <view class="wx-sheet-row">
        <text class="wx-row-label">昵称</text>
        <input
          v-model="authNickname"
          class="wx-nick-input" aria-label="昵称"
          type="text"
          placeholder="输入昵称，最多 8 字"
          :maxlength="NICKNAME_LIMIT"
          @blur="onAuthNicknameBlur"
          @confirm="onAuthNicknameBlur"
        />
        <view role="button" tabindex="0" class="wx-reroll-chip" hover-class="ink-btn-hover" @tap="onRerollAuthProfile">
          随机
        </view>
      </view>
      <!-- #endif -->

      <view class="wx-sheet-actions">
        <view role="button" tabindex="0"
          class="ink-btn wx-btn-skip"
          hover-class="ink-btn-hover"
          @tap="emit(starting ? 'skip' : 'close')"
        >
          {{ fromRoom ? '留在原房' : starting ? '跳过直接开局' : '取消' }}
        </view>
        <view role="button" tabindex="0"
          class="ink-btn ink-btn-primary wx-btn-ok"
          hover-class="ink-btn-hover"
          @tap="onConfirmWechatAuth"
        >
          {{ fromRoom ? (disband ? '解散并加入' : '退出并加入') : inviteCode ? '确认并加入' : starting ? '确认并开局' : '保存名片' }}
        </view>
      </view>
    </view>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { writeStorage } from '@/shared/utils/storage';
import { useAppStore } from '@/shared/stores/app';
import { NICKNAME_LIMIT, normalizeNickname } from '@/shared/utils/nickname';
import { triggerVibrate } from '@/shared/utils/audio';
import { generateRandomWebProfile, nextPresetAvatarUri } from '@/shared/utils/avatars';
import { processWechatAvatar } from '@/shared/utils/wechatProfile';

const props = defineProps<{
  starting?: boolean; inviteCode?: string; welcome?: boolean; undercover?: boolean;
  fromRoom?: string; disband?: boolean;
}>();
const heading = computed(() => props.fromRoom ? '换到房间 ' + props.inviteCode + '？'
  : props.inviteCode ? '进房前确认昵称' : props.welcome ? '先取个昵称吧' : '');
const inviteDescription = computed(() => {
  if (!props.inviteCode) return '';
  const privacy = '新房间的玩家会看到你的昵称和头像。';
  if (!props.fromRoom) return '即将加入房间 ' + props.inviteCode + '。' + privacy;
  if (props.disband) return '你是房主。将先解散房间 ' + props.fromRoom + '，所有玩家都会离开。' + privacy;
  return '将先退出房间 ' + props.fromRoom + (props.undercover ? '，原座位不保留。' : '，本机保留账本。') + privacy;
});
writeStorage('playbox_profile_prompted_v1', true);
const emit = defineEmits<{ (event: 'close' | 'skip' | 'saved'): void }>();
const appStore = useAppStore();
const authNickname = ref(appStore.nickname === '我' ? '' : appStore.nickname);
const authAvatar = ref(appStore.avatarUrl);
const busy = ref(false);

async function onAuthChooseAvatar(e: { detail?: { avatarUrl?: string } }) {
  const raw = e?.detail?.avatarUrl;
  if (!raw) return;
  busy.value = true;
  const saved = await processWechatAvatar(raw).finally(() => {
    busy.value = false;
  });
  if (saved) {
    authAvatar.value = saved;
  }
}

function onAuthNicknameBlur(e: { detail?: { value?: string } }) {
  const val = normalizeNickname(e?.detail?.value || '');
  if (val) {
    authNickname.value = val;
  }
}

function onConfirmWechatAuth() {
  if (busy.value) return uni.showToast({ title: '头像处理中', icon: 'none' });
  const nickname = normalizeNickname(authNickname.value);
  if (!nickname || nickname === '我')
    return uni.showToast({ title: '请填写能区分玩家的昵称', icon: 'none' });
  appStore.setProfile({ nickname, avatarUrl: authAvatar.value });
  emit('saved');
}

function onCycleAuthAvatar() {
  authAvatar.value = nextPresetAvatarUri(authAvatar.value);
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function onRerollAuthProfile() {
  const next = generateRandomWebProfile({
    nickname: authNickname.value,
    avatarUrl: authAvatar.value,
  });
  authNickname.value = next.nickname;
  authAvatar.value = next.avatarUrl;
  triggerVibrate('tap', appStore.vibrateEnabled);
}
</script>
<style scoped>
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
  max-height: 95vh;
  overflow-y: auto;
  width: 100%;
  max-width: 540px;
  box-sizing: border-box;
  border-radius: 22px 22px 0 0;
  background-color: #fffbf0;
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
  color: #1a1a2e;
}

.wx-sheet-close {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 1.5px solid #1a1a2e;
  background-color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 900;
}

.wx-sheet-desc {
  font-size: 14px;
  line-height: 1.5;
  color: #5c5e74;
  font-weight: 600;
}

.wx-sheet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background-color: #ffffff;
}

.wx-row-label {
  font-size: 13.5px;
  font-weight: 900;
  color: #1a1a2e;
  width: 34px;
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
  border: 2px solid #1a1a2e;
}

.wx-choose-avatar-tip {
  font-size: 13px;
  font-weight: 800;
  color: #0f766e;
}

.wx-nick-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  font-size: 16px;
  font-weight: 800;
  text-align: right;
  color: #1a1a2e;
}

.wx-reroll-chip {
  padding: 9px 10px;
  border-radius: 999px;
  border: 1.5px solid #1a1a2e;
  background-color: #ffd233;
  font-size: 14px;
  font-weight: 900;
  color: #1a1a2e;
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
  color: var(--ink);
  background: var(--accent-yellow);
  flex: 1.4;
  height: 44px;
  font-size: 14.5px;
}
</style>
