<template>
  <view :key="[room?.phase, room?.turn, self?.voted].join('-')" class="table"
    :class="{ 'dialog-open': awaitingResultAck || candidate, 'in-game': inGame }">
    <view class="bar">
      <view class="ink-btn" @tap="back">←</view>谁是卧底
      <button v-if="room && inGame" class="room-copy tabular-nums" :aria-label="'复制房间码 ' + room.code" @tap="copyCode">
        房间 {{ room.code }}<view class="copy-icon" />
      </button>
    </view>
    <view v-if="error" class="warn">{{ error }}</view>
    <ProfileSheet v-if="editing" :invite-code="inviteCode" @saved="finishProfile(true)" @close="finishProfile(false)" />
    <view v-if="!room && saved" class="ink-box panel">
      <view class="label">当前房间 · {{ saved.code }}</view>
      <view v-if="pending" class="hint busy" role="status">正在返回房间</view>
      <view v-else class="ink-btn action hero" @tap="send('read')">重新连接</view>
    </view>
    <block v-else-if="!room">
      <view class="ink-box panel hero">
        <view class="label">🕵️　多人联机 · 4～12 人</view>
        <view class="title">谁拿到了不同的词？</view>
        <view class="copy">每人用自己的手机进房。轮流描述手里的词，讨论后投出卧底。</view>
      </view>
      <view class="ink-box panel">
        <view class="line" @tap="editing = true">
          <image v-if="app.avatarUrl" class="avatar" :src="app.avatarUrl" mode="aspectFill" />
          <view class="grow label">{{ app.nickname }}</view>
          <view class="link">编辑名片</view>
        </view>
        <view class="ink-btn action hero" :class="{ busy: pending === 'create' }" @tap="enter(true)">{{
          pending === 'create' ? '正在创建房间' : '创建联机房间'
        }}</view>
        <view class="hint">已有房间？输入房主分享的 6 位房间码。</view>
        <view class="line">
          <input
            class="field grow"
            type="number"
            maxlength="6"
            v-model="code"
            placeholder="房间码"
            @confirm="enter(false)"
          />
          <view class="ink-btn small ink-btn-yellow" :class="{ busy: pending === 'join' }" @tap="enter(false)">{{
            pending === 'join' ? '加入中' : '加入房间'
          }}</view>
        </view>
      </view>
      <view class="hint">最高票者出局，平票重投。卧底全部出局则平民胜，场上卧底人数达到平民人数则卧底胜。</view>
    </block>
    <block v-else-if="self">
      <view v-if="inGame" class="ink-box hero game-info">
        <button class="game-summary" :aria-expanded="rulesOpen" @tap="rulesOpen = !rulesOpen">
          <text class="round-number">{{ room.winner ? '已结束' : '第 ' + (history.length + 1) + ' 轮' }}</text>
          <text>{{ selectedMode.name }} · {{ room.spyCount || 1 }} 卧底 · {{ room.players.length - (room.spyCount || 1) }} 好人</text>
          <view class="rules-toggle">{{ rulesOpen ? '收起' : '规则' }}<view class="chevron" :class="{ up: rulesOpen }" /></view>
        </button>
        <view v-if="rulesOpen" class="game-rules">
          <view>{{ selectedMode.name }}模式 · {{ selectedMode.info }}</view>
          <view>按名单顺序描述，讨论后投票。最高票者出局，平票重投。</view>
          <view>卧底全部出局，好人获胜。场上卧底人数不少于好人时，卧底获胜。</view>
          <view v-if="room.voteHistory">{{ room.revealVotes ? '每轮公布出局身份和投票去向。' : '匿名投票，身份在终局揭晓。' }}</view>
        </view>
      </view>
      <view v-else class="ink-box panel hero">
        <view class="line">
          <view class="grow">
            <view class="label">房间码</view>
            <view class="title tabular-nums">{{ room.code }}</view>
          </view>
          <view class="ink-btn small" @tap="copyCode">复制码</view>
        </view>
        <view class="line">
          <view class="grow label">{{ self.name }}{{ self.host ? '（房主）' : '' }}</view>
          <view v-if="room.rosterTag" class="link" :class="{ busy: pending === 'profile' }" @tap="rename">{{ pending === 'profile' ? '保存中' : '改名' }}</view>
        </view>
        <view class="copy">等待加入 · {{ room.players.length }} / 12 人</view>
        <view class="label lineup">
          {{ room.spyCount ? '卧底人数由房主发牌前选择' : '每局 1 名卧底，其余为平民' }}
        </view>
        <!-- #ifdef H5 -->
        <view
          v-if="room.players.length < 12"
          class="ink-btn action ink-btn-yellow"
          @tap="inviteFriends"
        >🔗 邀请好友进房</view>
        <!-- #endif -->
      </view>
      <view v-if="history.length" class="ink-box panel history">
        <view class="line" @tap="historyOpen = !historyOpen">
          <view class="grow label">{{ room.winner ? '对局复盘' : '投票记录' }} · {{ history.length }} 轮</view>
          <view class="link">{{ historyOpen ? '收起 ↑' : '查看各轮 ↓' }}</view>
        </view>
        <block v-if="historyOpen">
          <view v-if="room.winner" class="label">🏆 {{ room.winner }}获胜！</view>
          <view v-if="!room.voteHistory" class="hint">仅记录本次进房后收到的结果</view>
          <view v-for="(round, i) in history" :key="i" class="round">
            <view class="label">{{ room.voteHistory ? '第 ' + (history.length - i) + ' 轮' : '记录 ' + (history.length - i) }}</view>
            <view class="outcome">{{ voteResult(round.outcome, round.winner, showRole, round.victimRole, room.spyCount).text }}</view>
            <view v-if="round.retired" class="hint">本轮中止，以下为中止时的票数</view>
            <view v-for="(entry, j) in round.rows" :key="j" class="tally-row">{{ entry }}</view>
            <view v-if="round.ballots?.length" class="directions">
              <view class="label">投票去向</view>
              <view v-for="(pair, j) in round.ballots" :key="j" class="direction">
                <view class="grow">{{ pair.from }}</view><text>→</text><view class="grow">{{ pair.to }}</view>
              </view>
            </view>
          </view>
        </block>
      </view>
      <block v-if="room.phase === 'playing'">
        <view class="secret" @tap="toggle">
          <view class="title card-word">{{ visible ? room.word || '' : '🔒 查看我的词' }}</view>
          <view v-if="visible && room.mode === 'informed' && room.myRole" class="label">
            {{ room.myRole === 'spy' ? '你是卧底' : '你是平民' }}
          </view>
          <view class="label">{{ visible ? '轻触收起 · 15 秒后自动隐藏' : '仅自己可见 · 按座位顺序发言' }}</view>
        </view>
      </block>
      <view class="ink-box panel roster" :class="{ crowded: room.phase === 'playing' && room.players.length > 8 }">
        <view class="line">
          <view class="label grow">{{ room.winner ? '身份揭晓' : '玩家名单' }}{{ room.phase === 'playing' ? ' · 剩余 ' + alive.length + ' 人' : '' }}</view>
          <view v-if="readStatus" class="room-status busy" role="status">{{ readStatus }}</view>
          <block v-else>
            <view v-if="!stale" class="room-status">{{ live ? '已连接' : '自动更新' }}</view>
            <view class="link" @tap="refreshRoom">{{ stale ? '重试' : '刷新' }}</view>
          </block>
        </view>
        <view v-if="stale && !readStatus" class="connection-warning" role="status">
          {{ checkingVote ? '暂时无法确认是否投票成功，请先别重复投票。' : '暂时连不上房间，稍后会自动重试。' }}
        </view>
        <view v-if="room.phase === 'playing' && !stale" class="sync-note" aria-live="polite">
          <view v-if="self.voted" class="vote-sent">✓ 本轮已投票 · 等待其余 {{ alive.length - votes }} 人</view>
          <block v-if="!awaitingResultAck">
            <view class="line vote-progress">
              <view class="grow vote-track"><view class="vote-fill" :style="{ width: (100 * votes / alive.length) + '%' }" /></view>
              <text>已投 {{ votes }}/{{ alive.length }}</text>
            </view>
            <view v-if="votes && unvoted" class="waiting-names">未投 · {{ unvoted }}</view>
          </block>
        </view>
        <view v-if="room.phase === 'playing' && !stale && self.host && absent.length" class="absent">
          <view v-for="player in absent" :key="player.id" class="line">
            <view class="grow">未投且离线超过 90 秒 · {{ player.name }}</view>
            <view class="link" :class="{ busy: pending === 'retire' && actionTarget === player.id }" @tap="confirmAction('retire', player)">移出本局</view>
          </view>
        </view>
        <view v-for="(p, i) in room.players" :key="p.id" class="line seat">
          <image
            v-if="avatarSource(p.avatar)"
            class="avatar"
            :src="avatarSource(p.avatar)"
            mode="aspectFill"
          />
          <view v-else class="avatar fallback">{{ initial(p.name) }}</view>
          <view class="grow">
            {{ i + 1 }}. {{ p.name }}{{ p.host ? ' 👑' : '' }}{{ p.id === room.me ? '（我）' : '' }}
            <view v-if="p.alive && room.presence && !room.winner && !stale" class="presence"
              :class="{ paused: room.presence[p.id] }">
              {{ room.presence[p.id] === 'offline' ? '⏸ 离线' : room.presence[p.id] === 'away' ? '○ 暂离' : '● 在线' }}
            </view>
          </view>
          <view v-if="inGame && room.rosterTag && p.id === room.me"
            class="link" :class="{ busy: pending === 'profile' }" @tap="rename">{{ pending === 'profile' ? '保存中' : '改名' }}</view>
          <view v-if="room.winner" :class="{ warn: p.spy }"
            >{{ p.spy ? '卧底' : '平民' }} · {{ p.spy && room.mode === 'blank' ? '白板' : p.word }}</view
          >
          <view
            v-else-if="room.phase === 'waiting' && self.host && !p.host"
            class="link"
            :class="{ busy: pending === 'kick' && actionTarget === p.id }"
            @tap="confirmAction('kick', p)"
            >移出</view
          >
          <block v-else-if="room.phase === 'playing'">
            <view v-if="!p.alive" class="badge out">{{ eliminatedLabel(p, room, showRole) }}</view>
            <view v-else-if="!stale && !awaitingResultAck" class="badge" :class="p.voted ? 'voted' : 'unvoted'">
              {{ p.voted ? '✓ 已投' : '○ 未投' }}
            </view>
            <view
              v-if="p.alive && canVote && p.id !== room.me"
              class="ink-btn small ink-btn-yellow"
              @tap="choosePlayer(p)"
              >投票</view
            >
          </block>
        </view>
      </view>
      <block v-if="room.phase === 'waiting'">
        <view v-if="self.host" class="ink-box panel">
          <view class="label">本局模式 · 发牌后锁定</view>
          <view class="line modes">
            <view
              v-for="item in modes"
              :key="item.id"
              class="ink-btn grow small"
              :class="{ 'ink-btn-yellow': item.id === mode }"
              @tap="pending !== 'start' && (mode = item.id)"
            >
              {{ item.name }}{{ mode === item.id ? ' ✓' : '' }}
            </view>
          </view>
          <view class="hint">{{ selectedMode.info }}</view>
          <block v-if="room.spyCount">
            <view class="label">卧底人数 · {{ manualCount ? '手动' : '自动' }} {{ selectedCount }} 名</view>
            <view class="line modes">
              <view class="ink-btn grow small" :class="{ 'ink-btn-yellow': !manualCount }"
                @tap="pending !== 'start' && (manualCount = null)">自动</view>
              <view v-for="n in maxSpies" :key="n" class="ink-btn grow small"
                :class="{ 'ink-btn-yellow': manualCount === n }"
                @tap="pending !== 'start' && (manualCount = n)">{{ n }} 名</view>
            </view>
            <view class="hint">自动按在房人数分配，4～5 人配 1 名，6～8 人配 2 名，9～12 人配 3 名。</view>
          </block>
          <block v-if="room.voteHistory">
            <view class="line">
              <view class="label grow">公开出局身份和投票去向</view>
              <view class="ink-btn small" :class="{ 'ink-btn-yellow': revealVotes }"
                @tap="pending !== 'start' && (revealVotes = !revealVotes)">
                {{ revealVotes ? '已开启 ✓' : '已关闭' }}
              </view>
            </view>
            <view class="hint">开启后，每轮全员可见出局者身份和谁投了谁。关闭时只公布出局者和票数，终局揭晓身份。发牌后锁定。</view>
          </block>
          <view class="label">房主选题 · 每个主题 {{ questionsPerTheme }} 组</view>
          <ThemePicker :items="themes" :selected="theme" @pick="selectTheme" />
          <QuestionPicker v-if="theme" :key="theme" :selected="question" @pick="question = $event" />
        </view>
        <view
          v-if="self.host"
          class="ink-btn action ink-btn-yellow"
          :class="{ disabled: room.players.length < 4, busy: pending === 'start' }"
          @tap="room.players.length >= 4 && send('start')"
          >{{
            pending === 'start'
              ? '正在发牌'
              : room.players.length < 4
                ? '还差 ' + (4 - room.players.length) + ' 人'
                : room.spyCount ? '开始发牌 · ' + selectedCount + ' 名卧底' : '开始发牌'
          }}</view
        >
        <view v-else class="hint">等待房主发牌，请保持页面打开。</view>
        <view class="link" :class="{ busy: pending === 'close' || pending === 'leave' }" @tap="confirmAction(self.host ? 'close' : 'leave')">{{
          self.host ? '解散房间' : '退出房间'
        }}</view>
      </block>
      <view v-else-if="self.host" class="ink-btn action" :class="{ busy: pending === 'reset' }" @tap="confirmAction('reset')">{{
        pending === 'reset' ? '正在返回等待室' : room.winner ? '再来一局 · 返回等待室' : '中止本局'
      }}</view>
      <view v-else class="hint">房主可带大家返回等待室。</view>
      <view class="link" @tap="back">返回首页 · 保留座位</view>
      <view v-if="candidate" class="dialog-mask" @touchmove.stop @tap="cancelVote">
        <view class="ink-box game-dialog vote-confirm" role="dialog" aria-modal="true"
          aria-labelledby="vote-heading vote-name" aria-describedby="vote-note" @tap.stop>
          <scroll-view class="dialog-body" scroll-y>
            <view id="vote-heading" class="vote-heading">第 {{ history.length + 1 }} 轮 · 投票确认</view>
            <view class="vote-portrait">
              <image v-if="candidate.avatar" class="vote-photo" :src="candidate.avatar" mode="aspectFill" />
              <view v-else class="vote-photo">{{ initial(candidate.name) }}</view>
              <view class="vote-number">{{ candidate.number }} 号</view>
            </view>
            <view id="vote-name" class="title">{{ candidate.name }}</view>
            <view id="vote-note" class="vote-note">{{ room.revealVotes ? '本轮结束后公开选票' : '本轮匿名投票' }}，提交后不能改票。</view>
          </scroll-view>
          <view class="line vote-actions">
            <button class="ink-btn action" :disabled="pending === 'vote'" @tap="cancelVote">取消</button>
            <button class="ink-btn action ink-btn-yellow" :class="{ busy: pending === 'vote' }" :disabled="pending === 'vote'" @tap="submitVote">
              {{ pending === 'vote' ? '正在投票' : '确认投给 ' + candidate.number + ' 号' }}
            </button>
          </view>
        </view>
      </view>
      <view v-else-if="awaitingResultAck" class="dialog-mask" @touchmove.stop>
        <view class="ink-box game-dialog result" :class="'result-' + (ending?.tone || roundResult.tone)"
          role="dialog" aria-modal="true" aria-labelledby="result-title">
          <scroll-view class="dialog-body result-body" scroll-y>
            <view v-if="ending" class="final-out">{{ roundResult.text }}</view>
            <view id="result-title" class="title">{{ ending?.tone === 'victory' ? '🏆 ' : '' }}{{ ending ? ending.title : roundResult.title }}</view>
            <view v-if="ending?.role" class="result-role">你是{{ ending.role }}</view>
            <view v-else-if="!ending && roundResult.name" class="result-name">{{ roundResult.name }}</view>
            <view v-if="ballot.rows.length" class="tally">
              <view class="label">得票明细 · 共 {{ ballot.rows.length }} 票</view>
              <view :class="{ 'tally-columns': useTallyColumns }">
                <view v-for="(row, index) in ballot.rows" :key="index" class="tally-row">{{ row }}</view>
              </view>
            </view>
            <view v-if="!room.winner && !self.alive" class="copy">你已出局，可以继续旁观。</view>
            <view v-else-if="!room.winner" class="copy">{{ latestRound?.retired ? '本轮因离线中止，原票保留在记录里，不计入下一轮。' : '投票已记录，请讨论后再投票。' }}</view>
          </scroll-view>
          <button class="ink-btn action" @tap="acknowledgedTurn = room.turn">
            {{ room.winner ? '查看身份' : self.alive ? '进入下一轮' : '继续旁观' }}
          </button>
        </view>
      </view>
    </block>
  </view>
</template>
<script setup lang="ts">
import ProfileSheet from '@/shared/components/ProfileSheet.vue';
import { useAppStore } from '@/shared/stores/app';
import { partyAvatar, avatarSource } from '@/shared/utils/avatars';
import { NICKNAME_LIMIT } from '@/shared/utils/nickname';
import { themes, questionsPerTheme } from './topics';
import ThemePicker from './ThemePicker.vue';
import QuestionPicker from './QuestionPicker.vue';
import { pollDelay } from '@/shared/utils/rpc';
import { subscribeSignal } from '@/shared/utils/roomSignal';
import { getMemfireConfig } from '@/shared/utils/memfireConfig';
import { roomStorageKey } from '@/shared/utils/cloudConfig';
import { ref, computed, watch } from 'vue';
import { shareTextNative } from '@/shared/utils/platform';
import { onLoad, onShow, onHide, onUnload, onBackPress } from '@dcloudio/uni-app';
import { readStorage, writeStorage, removeStorage } from '@/shared/utils/storage';
import { triggerVibrate } from '@/shared/utils/audio';
import { back, usePrivateCard } from './table';
import { clearRoomAvatars, eliminatedLabel, isOlderSnapshot, requestRoom, roomCheckInterval, roomVibration, type GameMode, type Room, type Session, type Seat, type Action } from './room';
import { personalResult, splitVoteNotice, voteResult } from './voteResult';
const key = roomStorageKey('party_undercover_v1');
const saved = ref(readStorage<Session | null>(key, null));
const seatsKey = roomStorageKey('party_seats_v1');
const room = ref<Room>();
const inGame = computed(() => room.value?.phase === 'playing' || room.value?.phase === 'finished');
const self = computed(() => room.value?.players.find((p) => p.id === room.value?.me));
const rulesOpen = ref(false);
const stale = ref(false);
const checkingVote = ref(false);
const refreshing = ref(false);
const slowRead = ref(false);
const alive = computed(() => room.value?.players.filter((p) => p.alive) || []);
const votes = computed(() => alive.value.filter((p) => p.voted).length);
const unvoted = computed(() => alive.value.filter(p => !p.voted).map(p => p.name).join('、'));
const absent = computed(() => alive.value.filter(p =>
  !p.host && !p.voted && room.value?.presence?.[p.id] === 'offline'));
const latestRound = computed(() => room.value?.voteHistory?.slice(-1)[0]);
const showRole = computed(() => !!room.value?.revealVotes || room.value?.phase === 'finished');
const ballot = computed(() => splitVoteNotice(room.value?.notice || ''));
const ending = computed(() => room.value?.phase === 'finished' ? personalResult(room.value.winner, self.value) : undefined);
const useTallyColumns = computed(() =>
  ballot.value.rows.length > 6 && !latestRound.value?.tally.some(p => Array.from(p.name).length > 4),
);
const roundResult = computed(() => voteResult(
  ballot.value.outcome, room.value?.winner ?? null, showRole.value,
  latestRound.value?.victimRole, room.value?.spyCount,
));
const revealVotes = ref(false);
const historyOpen = ref(false);
// Older servers only return the most recent notice. Keep observed rounds while seated.
const observed = ref<{ outcome: string; rows: string[]; winner: string | null; ballots?: never; victimRole?: never; retired?: never }[]>([]);
const history = computed(() => {
  const rounds = room.value?.voteHistory;
  if (!rounds) return observed.value;
  return rounds.slice().reverse().map(r => ({
    ...r,
    rows: r.tally.map(p => p.name + ' · ' + p.count + ' 票'),
  }));
});
const acknowledgedTurn = ref<number>();
const awaitingResultAck = computed(() =>
  !!room.value?.notice && !!self.value && acknowledgedTurn.value !== room.value.turn &&
  (room.value.phase === 'finished' || (room.value.phase === 'playing' && (!self.value.alive || !self.value.voted))),
);
const canVote = computed(() =>
  room.value?.phase === 'playing' && self.value?.alive && !self.value.voted && !awaitingResultAck.value &&
    !stale.value && !checkingVote.value,
);
const { visible, toggle, hide } = usePrivateCard();
const app = useAppStore();
const initial = (name: string) => Array.from(name)[0];
const editing = ref(false);
const inviteCode = ref('');
const manualCount = ref<number | null>(null);
function spyLimit(size: number) {
  return size >= 9 ? 3 : size >= 6 ? 2 : 1;
}
const maxSpies = computed(() => spyLimit(room.value?.players.length ?? 0));
const selectedCount = computed(() => manualCount.value ?? maxSpies.value);
const modes = [
  { id: 'classic', name: '经典', info: '每个人只看自己的词，没人知道自己的身份。' },
  { id: 'informed', name: '知情', info: '翻牌时同时看到自己的词和身份。' },
  { id: 'blank', name: '白板', info: '卧底没有词，靠听大家的描述推理和伪装。' },
] as const;
const mode = ref<GameMode>('classic');
const selectedMode = computed(
  () =>
    modes.find((m) => m.id === (room.value?.phase === 'waiting' ? mode.value : room.value?.mode)) ??
    modes[0],
);

const theme = ref('');
const question = ref(0);
function selectTheme(value: string) {
  if (theme.value === value) return;
  theme.value = value;
  question.value = 0;
}
const code = ref('');
onLoad((options) => {
  const invite = String(options?.code ?? '');
  if (/^\d{6}$/.test(invite)) {
    code.value = invite;
    if (!saved.value) promptInvite();
  } else if (!saved.value && !readStorage('playbox_profile_prompted_v1', false)) editing.value = true;
});
function promptInvite() {
  inviteCode.value = code.value;
  editing.value = true;
}
function finishProfile(confirmed: boolean) {
  const invited = !!inviteCode.value;
  editing.value = false;
  inviteCode.value = '';
  if (confirmed && invited) enter(false);
}
const error = ref('');
const pending = ref<Action>();
const actionTarget = ref<string>();
const readStatus = computed(() => {
  if (pending.value !== 'read') return '';
  if (checkingVote.value) return '正在确认你的投票';
  if (stale.value) return '正在连接房间';
  if (refreshing.value) return '刷新中';
  return slowRead.value ? '正在更新' : '';
});
const selection = ref<{ id: string; turn: number }>();
const candidate = computed(() => {
  const game = room.value;
  const choice = selection.value;
  if (!game || !choice || !canVote.value || choice.turn !== game.turn || choice.id === game.me) return;
  const index = game.players.findIndex(p => p.id === choice.id && p.alive);
  if (index < 0) return;
  const player = game.players[index];
  return { id: player.id, number: index + 1, name: player.name, avatar: avatarSource(player.avatar) };
});
watch(candidate, player => {
  if (!player) selection.value = undefined;
});
function choosePlayer(player: Seat) {
  if (!room.value || !canVote.value || (pending.value && pending.value !== 'read')) return;
  hide();
  selection.value = { id: player.id, turn: room.value.turn };
}
function cancelVote() {
  if (pending.value !== 'vote') selection.value = undefined;
}
function submitVote() {
  if (candidate.value && pending.value !== 'vote') void send('vote', candidate.value.id);
}
onBackPress(() => {
  if (!candidate.value) return false;
  cancelVote();
  return true;
});
let generation = 0;
let polling: ReturnType<typeof setTimeout> | undefined;
let active = false;
let lastChange = Date.now();
let failures = 0;
const live = ref(false);
let disconnect: (() => void) | undefined;
let subscribed = '';
let dirty = false;
let reconcile = false;
let lastSignalRead = 0;
let staleTimer: ReturnType<typeof setTimeout> | undefined;
function disconnectRoom() {
  disconnect?.();
  disconnect = undefined;
  subscribed = '';
  live.value = dirty = reconcile = false;
}
function connectRoom(signal?: string) {
  if (!active || !signal || signal === subscribed) return;
  disconnectRoom();
  subscribed = signal;
  let connectedOnce = false;
  disconnect = subscribeSignal(getMemfireConfig(), { party: signal }, () => {
    if (dirty) return;
    dirty = true;
    if (!pending.value) schedule();
  }, online => {
    live.value = online;
    if (online) {
      // A reconnect may have missed a whole round, including a reset.
      reconcile = connectedOnce;
      connectedOnce = true;
    } else {
      dirty = true;
      if (!pending.value) schedule();
    }
  });
}
function refreshRoom() {
  if (!active || !saved.value || refreshing.value || (pending.value && pending.value !== 'read')) return;
  void send('read', undefined, true);
}
// #ifdef H5
window.addEventListener('online', refreshRoom);
function onVoteKey(event: KeyboardEvent) {
  if (event.key === 'Escape') cancelVote();
}
window.addEventListener('keydown', onVoteKey);
// #endif
function stop() {
  active = false;
  selection.value = undefined;
  disconnectRoom();
  clearTimeout(polling);
  clearTimeout(staleTimer);
  hide();
}
function schedule() {
  clearTimeout(polling);
  if (!active || !room.value) return;
  const playing = room.value.phase === 'playing';
  const voting = playing && room.value.players.some((p) => p.voted);
  const idle = room.value.phase === 'finished' ? 300000 : voting ? 0 : Date.now() - lastChange;
  const delay = pollDelay(idle, failures);
  const fallback = !playing ? Math.min(delay, 6000) : failures ? Math.min(8000, 1500 * failures) : voting ? 1500 : 3000;
  const interval = failures ? fallback : dirty
    ? Math.max(100, lastSignalRead + 500 - Date.now())
    : live.value ? roomCheckInterval(room.value.phase) : fallback;
  polling = setTimeout(() => {
    if (dirty) lastSignalRead = Date.now();
    void send('read', undefined, reconcile);
  }, interval);
}
onHide(stop);
onUnload(() => {
  // #ifdef H5
  window.removeEventListener('online', refreshRoom);
  window.removeEventListener('keydown', onVoteKey);
  // #endif
  stop();
  // Keep the seat returned by an in-flight create/join even if the user navigates back.
  if (pending.value === 'read') generation++;
});
onShow(() => {
  stop();
  active = true;
  const current = readStorage<Session | null>(key, null);
  if (current?.ticket !== saved.value?.ticket && !pending.value) {
    room.value = undefined;
    saved.value = current;
  }
  if (room.value?.phase === 'playing') stale.value = true;
  if (pending.value === 'read') refreshing.value = false;
  refreshRoom();
});
function clearSeat() {
  const seat = saved.value;
  if (!seat) return;
  disconnectRoom();
  clearRoomAvatars();
  clearTimeout(staleTimer);
  hide();
  saved.value = null;
  checkingVote.value = false;
  stale.value = false;
  room.value = undefined;
  const remaining = readStorage<Session[]>(seatsKey, []).filter(s => s.ticket !== seat.ticket);
  writeStorage(seatsKey, remaining);
  if (readStorage<Session | null>(key, null)?.ticket === seat.ticket) removeStorage(key);
  if (code.value && code.value !== seat.code) promptInvite();
}
function enter(create: boolean) {
  if (pending.value) return;
  error.value = '';
  const current = readStorage<Session | null>(key, null);
  // Pre-upgrade seats remain recoverable by code, but are never auto-selected after exit.
  const prior = current || (!create && readStorage<Session[]>(seatsKey, []).find(s => s.code === code.value));
  if (prior) {
    saved.value = prior;
    return void send('read');
  }
  if (!app.nickname.trim() || app.nickname === '我') {
    editing.value = true;
    return;
  }
  if (!create && !/^\d{6}$/.test(code.value)) return (error.value = '请输入 6 位房间码');
  void send(create ? 'create' : 'join');
}
// #ifdef H5
function inviteFriends() {
  if (!room.value) return;
  const { code } = room.value;
  const { origin, pathname } = window.location;
  shareTextNative({
    title: '谁是卧底 · 房间 ' + code,
    summary: '一起来玩「谁是卧底」！房间码 ' + code + '，打开链接即可加入。',
    url: origin + pathname + '#/packages/party/undercover?code=' + encodeURIComponent(code),
  });
}
// #endif
function rename() {
  if (!self.value || (pending.value && pending.value !== 'read')) return;
  const seat = self.value.id;
  uni.showModal({
    title: '修改本房间昵称',
    editable: true,
    content: self.value.name,
    placeholderText: '请输入 1～8 字昵称',
    confirmText: '保存',
    success: (r) => {
      if (!r.confirm || self.value?.id !== seat) return;
      const name = r.content?.trim();
      if (!name || Array.from(name).length > NICKNAME_LIMIT)
        return uni.showToast({ title: '请输入 1～8 字昵称', icon: 'none' });
      if (name !== self.value.name) void send('profile', undefined, false, name);
    },
  });
}
function copyCode() {
  if (room.value) uni.setClipboardData({ data: room.value.code });
}
function confirmAction(action: 'kick' | 'retire' | 'reset' | 'close' | 'leave', p?: Seat) {
  if (pending.value && pending.value !== 'read') return;
  const turn = room.value?.turn;
  const title = {
    kick: '移出 ' + p?.name + '？',
    retire: '让 ' + p?.name + ' 本局出局？',
    reset: '全员返回等待室？',
    leave: '退出房间？',
    close: '解散房间？',
  }[action];
  uni.showModal({
    title,
    content: action === 'retire' ? '该玩家将旁观至下一局。本轮中止，已投票保留在记录中，按剩余人数判定胜负或开始新一轮。'
      : '确认后立即生效。',
    success: (r) => {
      if (r.confirm && turn === room.value?.turn) void send(action, p?.id);
    },
  });
}
async function send(action: Action, target?: string, force = false, name?: string) {
  // A write supersedes an in-flight poll. Its late response must not undo the new state.
  if (pending.value && ((action === 'read' && !force) || pending.value !== 'read')) return;
  clearTimeout(polling);
  if (action === 'read') dirty = reconcile = false;
  refreshing.value = force;
  slowRead.value = false;
  let verifyVote = false;
  pending.value = action;
  actionTarget.value = target;
  const current = ++generation;
  // Keep fast background checks invisible. Manual refresh gets immediate feedback.
  const loadingTimer = action === 'read' && !force && room.value
    ? setTimeout(() => { if (current === generation) slowRead.value = true; }, 600)
    : undefined;
  try {
    const result = await requestRoom(
      action,
      action === 'create' || action === 'join'
        ? { name: app.nickname.trim(), avatar: partyAvatar(app.avatarUrl), code: code.value }
        : {
            ...saved.value,
            name,
            ...(action === 'start'
              ? { mode: mode.value, theme: theme.value, question: question.value, revealVotes: revealVotes.value,
                  spyCount: manualCount.value ?? 'auto' }
              : {}),
            turn: room.value?.turn,
            target,
            etag: action === 'read' && !force && !stale.value && !checkingVote.value ? room.value?.etag : undefined,
          },
      !force && !stale.value && !checkingVote.value ? room.value : undefined,
    );
    if (current !== generation) return;
    if ('left' in result) return clearSeat();
    if (!('unchanged' in result) && room.value && isOlderSnapshot(room.value, result))
      throw new Error('房间有新变化，请刷新后再试');
    error.value = '';
    failures = 0;
    stale.value = false;
    clearTimeout(staleTimer);
    const snapshot = 'unchanged' in result ? room.value : result;
    connectRoom(snapshot?.signal);
    if (active && snapshot?.phase === 'playing')
      staleTimer = setTimeout(() => { stale.value = true; }, 8500);
    if ('unchanged' in result) return;
    if (checkingVote.value) {
      checkingVote.value = false;
      if (result.turn === room.value?.turn && !result.players.find(p => p.id === result.me)?.voted)
        uni.showToast({ title: '这次没投成功，请重新投票', icon: 'none', duration: 3500 });
    }
    if (room.value?.code !== result.code || (result.phase === 'waiting' && room.value.phase !== 'waiting')) {
      rulesOpen.value = false;
      observed.value = [];
      revealVotes.value = false;
      manualCount.value = null;
    }
    if (manualCount.value && manualCount.value > spyLimit(result.players.length)) manualCount.value = null;
    const vibration = roomVibration(room.value, result);
    if (active && vibration) triggerVibrate(vibration, app.vibrateEnabled);
    if (result.turn !== room.value?.turn) {
      hide();
      historyOpen.value = false;
      if (!result.voteHistory && result.notice)
        observed.value.unshift({ ...splitVoteNotice(result.notice), winner: result.winner });
    }
    if (
      !room.value ||
      room.value.turn !== result.turn ||
      room.value.players.length !== result.players.length ||
      room.value.players.some(
        (p, i) => p.voted !== result.players[i].voted || p.id !== result.players[i].id,
      )
    ) {
      lastChange = Date.now();
    }
    if (room.value?.code !== result.code) {
      acknowledgedTurn.value = undefined;
      mode.value = 'classic';
      selectTheme('');
    }
    if (result.phase !== 'waiting') question.value = 0;
    room.value = result;
    if (result.ticket !== saved.value?.ticket || !readStorage<Session | null>(key, null)) {
      saved.value = { code: result.code, ticket: result.ticket };
      writeStorage(key, saved.value);
    }
    if (action === 'read' && code.value && code.value !== result.code) {
      uni.showToast({ title: '已回到当前房间，请先退出或解散再换房', icon: 'none', duration: 3000 });
    }
    code.value = '';
  } catch (e) {
    if (current !== generation) return;
    failures++;
    const message = (e as Error).message;
    const lostSeat = ['房间不存在或已过期', '座位已失效'].includes(message);
    const retrying = room.value && !lostSeat && (action === 'read' || action === 'vote');
    const unavailable = /配置|密钥|升级脚本|云函数|请求格式|HTTPS/.test(message);
    error.value = retrying ? '' : unavailable ? '暂时无法联机，请稍后再试' : message;
    if (action === 'read' || action === 'vote') stale.value = true;
    if (action === 'vote') {
      checkingVote.value = true;
      verifyVote = true;
    } else if (action !== 'read') uni.showToast({ title: error.value, icon: 'none' });
    if (action !== 'join' && action !== 'create' && lostSeat) clearSeat();
  } finally {
    clearTimeout(loadingTimer);
    if (current === generation) {
      pending.value = undefined;
      refreshing.value = false;
      actionTarget.value = undefined;
      if (verifyVote && active && saved.value) refreshRoom();
      else schedule();
    }
  }
}
</script>
<style scoped>
@import './table.css';
.in-game .bar { margin-bottom: 12px; }
.room-copy {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-left: auto;
  padding: 0 10px;
  min-height: 36px;
  font-size: 14px;
  font-weight: 800;
  color: var(--ink);
  border-radius: 10px;
  background: #eee7ff;
}
.copy-icon, .copy-icon::before {
  box-sizing: border-box;
  width: 11px;
  height: 13px;
  border: 1.5px solid currentColor;
  border-radius: 3px;
}
.copy-icon { position: relative; margin: 3px 0 0 3px; }
.copy-icon::before {
  content: '';
  position: absolute;
  left: -5px;
  top: -5px;
  border-right: 0;
  border-bottom: 0;
}
.game-info { margin-bottom: 12px; border-radius: 12px; }
.game-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  min-height: 44px;
  font-size: 14px;
  color: var(--ink);
  font-weight: 700;
}
.round-number {
  padding: 4px 9px;
  border-radius: 7px;
  color: white;
  background: var(--ink);
  font-size: 13px;
}
.rules-toggle { display: flex; align-items: center; gap: 6px; }
.chevron {
  width: 8px;
  height: 8px;
  border: solid currentColor;
  border-width: 0 2px 2px 0;
  transform: translateY(-2px) rotate(45deg);
}
.chevron.up { transform: translateY(2px) rotate(225deg); }
.game-rules { margin: 0 12px; padding: 8px 0 12px; border-top: 1px dashed var(--ink); font-size: 14px; line-height: 1.7; }
.in-game .secret { margin: 12px 0; padding: 12px 8px; }
.in-game .history { margin-bottom: 12px; padding: 0 14px; }
.in-game .roster { padding: 4px 14px 10px; }
.room-status {
  display: flex;
  align-items: center;
  min-height: 40px;
  font-size: 13px;
  color: #096143;
}
.room-status:not(.busy)::before {
  content: '';
  width: 6px;
  height: 6px;
  margin-right: 5px;
  background: currentColor;
  border-radius: 50%;
}
.busy::before {
  content: '';
  display: inline-block;
  flex: none;
  box-sizing: border-box;
  width: 1em;
  height: 1em;
  margin-right: 6px;
  vertical-align: -.12em;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: room-spin .75s linear infinite;
}
@keyframes room-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .busy::before { animation: none; }
}
.connection-warning {
  background: #fff1ce;
  color: #734400;
  border-radius: 8px;
  font-size: 14px;
  padding: 8px 10px;
  margin: 4px 0 10px;
}
.vote-sent { color: #075039; background: #c5f5de; padding: 4px 8px; border-radius: 8px; }
@media (max-width: 360px) {
  .in-game { padding-left: 12px; padding-right: 12px; }
  .game-summary { padding: 6px 8px; font-size: 13px; }
  .in-game .seat { gap: 6px; }
}
.lineup {
  margin-top: 8px;
  font-size: 16px;
}
.dialog-mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 16px;
  padding: calc(16px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px))
    calc(16px + env(safe-area-inset-bottom, 0px)) calc(16px + env(safe-area-inset-left, 0px));
  background: rgba(26, 26, 46, .58);
  overscroll-behavior: contain;
}
.game-dialog {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  max-width: 400px;
  max-height: 100%;
  padding: 18px;
  text-align: center;
  overflow-wrap: anywhere;
}
.dialog-body {
  flex: 0 1 auto;
  min-height: 0;
  height: auto;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.vote-confirm {
  max-width: 360px;
  padding: 0 0 18px;
  overflow: hidden;
  background: var(--bg-paper);
}
.vote-heading {
  background: #c7b4ff;
  border-bottom: 2px solid var(--ink);
  padding: 18px 0 48px;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1px;
}
.vote-portrait {
  position: relative;
  width: 80px;
  height: 80px;
  margin: -40px auto 0;
}
.vote-photo {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 2px solid var(--ink);
  background: #fff;
  font-size: 32px;
  font-weight: 900;
  line-height: 76px;
}
.vote-number {
  position: absolute;
  bottom: 0;
  left: 75%;
  padding: 3px 9px;
  white-space: nowrap;
  background: var(--ink);
  color: white;
  border-radius: 16px;
  font-size: 14px;
  font-weight: 900;
}
.vote-confirm .title {
  margin: 10px 16px 6px;
  font-size: 26px;
}
.vote-note {
  margin: 0 16px;
  font-size: 14px;
  line-height: 1.6;
  color: #484860;
}
.vote-actions {
  flex: none;
  padding: 18px 16px 0;
}
.vote-actions .action {
  margin: 0;
  color: var(--ink);
}
.vote-actions .ink-btn-yellow {
  flex: 1.85;
}
@media (max-height: 400px) {
  .vote-heading { padding: 8px 0 34px; }
  .vote-portrait { width: 56px; height: 56px; margin-top: -28px; }
  .vote-photo { font-size: 24px; line-height: 52px; }
  .vote-confirm .title { font-size: 22px; margin: 5px 16px 2px; }
  .vote-actions { padding-top: 10px; }
}
.result .title {
  margin: 0 0 4px;
  font-size: 28px;
}
.result-name {
  font-size: 20px;
  font-weight: 700;
  line-height: 1.4;
}
.result-role {
  display: inline-block;
  margin: 4px 0;
  padding: 4px 14px;
  background: #fff5cb;
  border: 2px solid var(--ink);
  border-radius: 20px;
  font-size: 15px;
  font-weight: 900;
}
.final-out { margin-bottom: 6px; font-size: 18px; font-weight: 800; line-height: 1.5; }
@media (max-width: 360px) {
  .final-out { font-size: 16px; }
  .result-victory .title { font-size: 24px; }
}
.result-defeat { background: #373946; color: #fff; }
.result-defeat .result-role { background: #505361; border-color: #c9cbd6; }
.result-defeat .tally { background: #f0f1f5; color: var(--ink); }
.result-neutral { background: #e1e8f5; }
.result-civilian { background: var(--accent-pink); }
.result-spy { background: #8ae5c1; }
.result-victory { background: var(--accent-yellow); }
.tally {
  background: rgba(255, 255, 255, .8);
  border-radius: 12px;
  padding: 10px 16px;
  margin: 10px 0;
  text-align: left;
}
.tally-columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 12px;
  font-size: 14px;
}
.tally-columns .tally-row:nth-last-child(2):nth-child(odd) {
  border-bottom: none;
}
.tally-row {
  padding: 6px 0;
  overflow-wrap: anywhere;
  border-bottom: 1px dashed rgba(26, 26, 46, .22);
}
.tally-row:last-child {
  border-bottom: none;
}
.result .action {
  flex: none;
  width: 100%;
  margin-bottom: 0;
  color: var(--ink);
  background: white;
}
/* #ifdef H5 */
.table {
  box-sizing: border-box;
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
}
.table.dialog-open {
  overflow: hidden;
}
.dialog-mask {
  height: 100dvh;
}
/* #endif */
.modes {
  margin-top: 12px;
}
.modes .small {
  padding: 10px 4px;
}
.secret .card-word {
  min-height: 36px;
}
.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  flex-shrink: 0;
}
.fallback {
  background: #e8e1ff;
  text-align: center;
  line-height: 34px;
}
.disabled {
  opacity: 0.6;
}
.line .field {
  min-width: 0;
  margin-top: 0;
}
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
.badge {
  flex-shrink: 0;
  border: 1.5px solid currentColor;
  border-radius: 8px;
  padding: 4px 7px;
  font-size: 13px;
  font-weight: 900;
  white-space: nowrap;
}
.voted { color: #075039; background: #a6f2cd; }
.sync-note { font-size: 13px; line-height: 1.7; font-weight: 700; margin-bottom: 10px; }
.vote-progress { margin: 8px 0; }
.crowded .vote-progress { margin: 0 0 4px; }
.crowded .sync-note { margin-bottom: 4px; }
.crowded .seat { min-height: 44px; line-height: 1.15; }
.crowded .presence { margin-top: 1px; }
.vote-track { height: 10px; border: 1.5px solid var(--ink); border-radius: 8px; overflow: hidden; background: #fff2b9; }
.vote-fill { height: 100%; background: #239668; transition: width .2s; }
.waiting-names { overflow-wrap: anywhere; }
.presence { color: #096143; font-size: 12px; margin-top: 2px; }
.presence.paused { color: #92500d; }
.absent { background: #fff1ce; padding: 6px 10px; border-radius: 10px; font-size: 13px; }
.unvoted { color: #734400; background: #ffea96; }
.out { color: #474759; background: #dedee5; }
.seat .small { padding: 8px 10px; flex-shrink: 0; }
.history { padding: 10px 16px; }
.round {
  border-top: 2px solid var(--ink);
  padding: 14px 0;
  overflow-wrap: anywhere;
}
.outcome { margin: 6px 0; font-weight: 900; }
.directions { margin-top: 12px; padding: 12px; background: #f0eaff; border-radius: 10px; }
.direction { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
.direction .grow { flex: 1; }
.direction .grow:last-child { text-align: right; }
</style>
