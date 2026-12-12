<template>
  <view class="table">
    <view class="bar"><view class="ink-btn" @tap="back">←</view>谁是卧底</view>
    <view v-if="error" class="warn">{{ error }}</view>
    <block v-if="!room">
      <view class="ink-box panel hero">
        <view class="label">🕵️　4～12 人 · 1 名卧底</view>
        <view class="title">谁拿到了不同的词？</view>
        <view class="copy"
          >每人用自己的手机进房。轮流用一句话描述自己的词，别直接说出答案。讨论后各投一票。</view
        >
      </view>
      <view v-if="saved" class="ink-box panel">
        <view class="ink-btn action ink-btn-yellow" @tap="send('read')">回到房间 {{ saved.code }}</view>
        <view class="link" @tap="forget">忘记这个座位</view>
      </view>
      <view v-else class="ink-box panel">
        <view class="label">你的昵称</view>
        <input class="field" v-model="name" maxlength="10" placeholder="朋友怎么称呼你？" />
        <view class="ink-btn action hero" @tap="enter(true)">{{pending === 'create' ? '正在建房…' : '创建房间'}}</view>
        <view class="hint">已有房间？向房主索取 6 位房间码。</view>
        <input class="field" type="number" maxlength="6" v-model="code" placeholder="输入房间码" />
        <view class="ink-btn action ink-btn-yellow" @tap="enter(false)">{{pending === 'join' ? '正在加入…' : '加入房间'}}</view>
      </view>
      <view class="hint">最高票者出局，平票重投。卧底出局则平民胜，卧底坚持到最后两人则卧底胜。</view>
    </block>
    <block v-else-if="self">
      <view class="ink-box panel hero">
        <view class="line">
          <view class="grow">
            <view class="label">房间码 · {{ self.name }}{{ self.host ? '（房主）' : '' }}</view>
            <view class="title tabular-nums">{{ room.code }}</view>
          </view>
          <view class="ink-btn small" @tap="copyCode">复制</view>
        </view>
        <view v-if="room.phase === 'waiting'" class="copy"
          >等待加入 · {{ room.players.length }} / 12 人</view
        >
        <view v-else-if="room.winner" class="title">{{ room.winner }}获胜！</view>
        <view v-else class="copy">剩余 {{ alive.length }} 人 · {{ votes }} 人已投票</view>
        <view v-if="room.notice" class="label">{{ room.notice }}</view>
      </view>
      <block v-if="room.phase === 'playing'">
        <view class="secret" @tap="toggle">
          <view class="title">{{ visible ? room.word : '🔒 查看我的词' }}</view>
          <view class="label">{{ visible ? '轻触收起 · 15 秒后自动隐藏' : '只有你能查看这张牌' }}</view>
        </view>
        <view class="hint">{{
          !self.alive
            ? '你已出局，可以继续旁观。'
            : self.voted
              ? '已投票，等待其他玩家。'
              : '按名单顺序依次描述。讨论结束后，投给你怀疑的玩家。'
        }}</view>
      </block>
      <view class="ink-box panel">
        <view class="line"
          ><view class="label grow">{{ room.winner ? '身份揭晓' : '玩家名单' }}</view
          ><view class="link" @tap="send('read')">刷新</view></view
        >
        <view v-for="(p, i) in room.players" :key="p.id" class="line seat">
          <view class="grow"
            >{{ i + 1 }}. {{ p.name }}{{ p.host ? ' 👑' : ''
            }}{{ p.id === room.me ? '（我）' : '' }}</view
          >
          <view v-if="room.winner" :class="{ warn: p.spy }"
            >{{ p.spy ? '卧底' : '平民' }} · {{ p.word }}</view
          >
          <view
            v-else-if="room.phase === 'waiting' && self.host && !p.host"
            class="link"
            @tap="confirmAction('kick', p)"
            >移出</view
          >
          <block v-else-if="room.phase === 'playing'">
            <view class="hint">{{ !p.alive ? '出局' : p.voted ? '已投' : '待投' }}</view>
            <view
              v-if="p.alive && self.alive && !self.voted && p.id !== room.me"
              class="ink-btn small ink-btn-yellow"
              @tap="confirmAction('vote', p)"
              >{{pending === 'vote' && voteTarget === p.id ? '提交中…' : '投票'}}</view
            >
          </block>
        </view>
      </view>
      <block v-if="room.phase === 'waiting'">
        <view v-if="self.host" class="ink-btn action ink-btn-yellow" @tap="send('start')">{{
          pending === 'start' ? '发牌中…' : room.players.length < 4 ? '还差 ' + (4 - room.players.length) + ' 人' : '开始发牌'
        }}</view>
        <view v-else class="hint">等待房主发牌，请保持页面打开。</view>
        <view class="link" @tap="confirmAction(self.host ? 'close' : 'leave')">{{
          self.host ? '解散房间' : '退出房间'
        }}</view>
      </block>
      <view v-else-if="self.host" class="ink-btn action" @tap="confirmAction('reset')">{{
        room.winner ? '再来一局 · 返回等待室' : '中止本局'
      }}</view>
      <view v-else class="hint">房主可带大家返回等待室。</view>
      <view class="link" @tap="pauseRoom">暂离并保留座位</view>
    </block>
  </view>
</template>
<script setup lang="ts">
import { pollDelay } from '@/shared/utils/rpc';
import { ref, computed } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { readStorage, writeStorage, removeStorage } from '@/shared/utils/storage';
import { back, usePrivateCard } from './table';
import { requestRoom, type Room, type Session, type Seat, type Action } from './room';
const key = 'party_undercover_v1';
const saved = ref(readStorage<Session | null>(key, null));
const room = ref<Room>();
const self = computed(() => room.value?.players.find((p) => p.id === room.value?.me));
const alive = computed(() => room.value?.players.filter((p) => p.alive) || []);
const votes = computed(() => alive.value.filter((p) => p.voted).length);
const { visible, toggle, hide } = usePrivateCard();
const name = ref('');
const code = ref('');
const error = ref('');
const pending = ref<Action>();
const voteTarget = ref<string>();
let generation = 0;
function pauseRoom() {
  if (pending.value && pending.value !== 'read') return;
  generation++;
  pending.value = undefined;
  hide();
  room.value = undefined;
  error.value = '';
}
let polling: ReturnType<typeof setTimeout> | undefined;
let active = false;
let lastChange = Date.now();
let failures = 0;
function stop() {
  active = false;
  clearTimeout(polling);
  hide();
}
function schedule() {
  clearTimeout(polling);
  if (!active || !room.value) return;
  const playing = room.value.phase === 'playing';
  const voting = playing && room.value.players.some(p=>p.voted);
  const idle = room.value.phase === 'finished' ? 300000 : voting ? 0 : Date.now() - lastChange;
  const delay = pollDelay(idle, failures);
  polling = setTimeout(() => void send('read'), playing && !failures ? Math.min(delay, 6000) : delay);
}
onHide(stop);
onUnload(() => {
  stop();
  generation++;
});
onShow(() => {
  stop();
  active = true;
  if (saved.value) void send('read');
});
function clearSeat() {
  hide();
  saved.value = null;
  room.value = undefined;
  removeStorage(key);
}
function forget() {
  uni.showModal({
    title: '忘记座位？',
    content: '此手机将无法恢复原来的身份。',
    success: (r) => {
      if (r.confirm && !pending.value) clearSeat();
    },
  });
}
function enter(create: boolean) {
  if (!name.value.trim()) return (error.value = '请填写昵称');
  if (!create && !/^\d{6}$/.test(code.value)) return (error.value = '请输入 6 位房间码');
  void send(create ? 'create' : 'join');
}
function copyCode() {
  if (room.value) uni.setClipboardData({ data: room.value.code });
}
function confirmAction(action: 'vote' | 'kick' | 'reset' | 'close' | 'leave', p?: Seat) {
  if (pending.value && pending.value !== 'read') return;
  const turn = room.value?.turn;
  const title = {
    vote: '投给 ' + p?.name + '？',
    kick: '移出 ' + p?.name + '？',
    reset: '全员返回等待室？',
    leave: '退出房间？',
    close: '解散房间？',
  }[action];
  uni.showModal({
    title,
    content: action === 'vote' ? '本轮不能改票。' : '确认后立即生效。',
    success: (r) => {
      if (r.confirm && turn === room.value?.turn) void send(action, p?.id);
    },
  });
}
async function send(action: Action, target?: string) {
  // A write supersedes an in-flight poll. Its late response must not undo the new state.
  if (pending.value && (action === 'read' || pending.value !== 'read')) return;
  clearTimeout(polling);
  pending.value = action;
  voteTarget.value = target;
  const current = ++generation;
  try {
    const result = await requestRoom(
      action,
      action === 'create' || action === 'join'
        ? { name: name.value.trim(), code: code.value }
        : { ...saved.value, turn: room.value?.turn, target, etag: action === 'read' ? room.value?.etag : undefined },
    );
    if (current !== generation) return;
    error.value = '';
    failures = 0;
    if ('unchanged' in result) return;
    if ('left' in result) return clearSeat();
    if (result.turn !== room.value?.turn) hide();
    if (!room.value || room.value.turn !== result.turn || room.value.players.length !== result.players.length ||
        room.value.players.some((p,i) => p.voted !== result.players[i].voted || p.id !== result.players[i].id)) {
      lastChange = Date.now();
    }
    room.value = result;
    if (result.ticket !== saved.value?.ticket) {
      saved.value = { code: result.code, ticket: result.ticket };
      writeStorage(key, saved.value);
    }
  } catch (e) {
    if (current !== generation) return;
    failures++;
    error.value = (e as Error).message;
    if (action !== 'read') uni.showToast({ title: error.value, icon: 'none' });
    if (['房间不存在或已过期', '座位已失效'].includes(error.value)) clearSeat();
  } finally {
    if (current === generation) {
      pending.value = undefined;
      voteTarget.value = undefined;
      schedule();
    }
  }
}
</script>
<style scoped>
@import './table.css';
.small {
  font-size: 14px;
  padding: 8px 14px;
}
.seat {
  border-top: 1px dashed #ccc;
  min-height: 52px;
  font-size: 16px;
  font-weight: 700;
}
</style>
