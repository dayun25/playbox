<template>
  <view class="feedback-mask">
    <view class="ink-box feedback-card">
      <template v-if="issue">
        <text class="heading">反馈已提交</text>
        <text class="note">感谢反馈！可在 GitHub Issue #{{ issue }} 查看处理进度。</text>
        <view class="actions">
          <button class="ink-btn" hover-class="ink-btn-hover" @tap="copyLink">复制链接</button>
          <button class="ink-btn ink-btn-yellow" hover-class="ink-btn-hover" @tap="emit('close')">完成</button>
        </view>
      </template>
      <template v-else>
        <text class="heading">问题反馈</text>
        <text class="note">标题和描述会公开发布到 GitHub。请勿填写房间码、联系方式或其他隐私信息。</text>
        <view class="field">
          <text>标题</text>
          <input v-model="title" class="title-input" :maxlength="80" :disabled="sending" placeholder="简短概括遇到的问题" />
        </view>
        <view class="field">
          <view class="detail-label">
            <text>问题描述</text>
            <text class="count">{{ detail.length }}/1000</text>
          </view>
          <textarea v-model="detail" class="detail-input" :maxlength="1000" :disabled="sending"
            placeholder="在哪个工具里？做了哪些操作？实际发生了什么？" />
        </view>
        <view v-if="error" class="error">
          <text>{{ error }}</text>
          <button class="copy" @tap="copyLink">复制问题列表链接</button>
        </view>
        <view class="actions">
          <button class="ink-btn" :disabled="sending" hover-class="ink-btn-hover" @tap="emit('close')">取消</button>
          <button class="ink-btn ink-btn-yellow" :disabled="!ready" hover-class="ink-btn-hover" @tap="submit">
            {{ sending ? '提交中…' : '公开提交' }}
          </button>
        </view>
      </template>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { getMemfireConfig } from '@/shared/utils/cloudConfig';
import { rpc } from '@/shared/utils/rpc';

const emit = defineEmits<{ (e: 'close'): void }>();
const title = ref('');
const detail = ref('');
const sending = ref(false);
const error = ref('');
const issue = ref(0);
const ready = computed(() => !sending.value && !issue.value && !!title.value.trim() && !!detail.value.trim());

async function submit() {
  if (!ready.value) return;
  const cfg = getMemfireConfig();
  if (!cfg.url || !cfg.anonKey) {
    error.value = '反馈服务暂未开启';
    return;
  }
  sending.value = true;
  error.value = '';
  try {
    const result = await rpc<{ number: number }>(cfg, 'feedback', {
      action: 'submit', title: title.value.trim(), detail: detail.value.trim(),
    });
    if (!Number.isSafeInteger(result.number) || result.number <= 0)
      throw new Error('未能确认提交结果，请查看问题列表');
    issue.value = result.number;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '提交失败，请稍后重试';
  } finally {
    sending.value = false;
  }
}

function copyLink() {
  const list = 'https://github.com/dayun25/playbox/issues';
  uni.setClipboardData({
    data: issue.value ? list + '/' + issue.value : list,
    fail: () => uni.showToast({ title: '复制失败，请检查剪贴板权限', icon: 'none' }),
  });
}
</script>

<style scoped>
.feedback-mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
  background: rgba(26, 26, 46, 0.6);
}
.feedback-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px;
  width: 100%;
  max-width: 380px;
  max-height: 100%;
  overflow-y: auto;
  background: var(--bg-paper);
}
.heading { font-size: 20px; font-weight: 900; }
.note, .error { font-size: 13px; line-height: 1.55; color: var(--ink-muted); }
.field { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 800; }
.detail-label { display: flex; justify-content: space-between; align-items: center; }
.count { color: var(--ink-muted); font-size: 12px; }
.title-input, .detail-input {
  width: 100%;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: white;
  font-size: 16px;
  font-weight: 400;
}
.title-input { height: 42px; padding: 0 10px; }
.detail-input { height: 118px; padding: 10px; line-height: 1.5; }
.error { color: #BE123C; }
.copy { color: var(--ink); text-decoration: underline; font-size: 13px; margin: 6px 0 0; }
.actions { display: flex; gap: 10px; }
.actions .ink-btn { height: 42px; flex: 1; font-size: 15px; }
.actions .ink-btn[disabled] { background: var(--bg-paper-alt); color: var(--ink-muted); box-shadow: none; }
</style>
