/**
 * 全能通用计分板 — 纯函数计分引擎
 * - 不可变流水账重放（支持独立加减 / 零和划账 / 批量录入 / 清零 / 精准撤销）
 * - CRDT 风格多端流水合并（天然兼容多人同时记分，不覆盖不丢账）
 * - 贪心最少转账次数结算算法
 * - 紧凑分享快照编解码
 */

import { generateId } from '@/shared/utils/id';
import { normalizeNickname } from '@/shared/utils/nickname';
import type {
  BoardState,
  HistoryRow,
  PlayerStanding,
  ScoreEvent,
  ScorePlayer,
  ScoreSession,
  SettlementTransfer
} from './types';

export const PLAYER_COLORS = [
  '#FFD644',
  '#7CC4FF',
  '#FF8787',
  '#5EEAD4',
  '#FF9EBB',
  '#C4B5FD',
  '#FDBA74',
  '#A7F3D0',
  '#FDE047',
  '#93C5FD',
  '#FDA4AF',
  '#86EFAC'
];

export const DEFAULT_QUICK_STEPS = [1, 5, 10];
export const MIN_PLAYERS = 1;

function roundScore(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatScoreNumber(n: number): string {
  const r = roundScore(n);
  if (Object.is(r, -0)) return '0';
  return Number.isInteger(r) ? String(r) : String(r);
}

export function formatSignedScore(n: number): string {
  const r = roundScore(n);
  if (r > 0) return `+${formatScoreNumber(r)}`;
  return formatScoreNumber(r);
}

export function createDefaultPlayers(
  count: number,
  names?: string[],
  avatars?: string[],
  clientIds?: string[]
): ScorePlayer[] {
  const safeCount = Math.max(MIN_PLAYERS, Math.round(count) || MIN_PLAYERS);
  return Array.from({ length: safeCount }, (_, idx) => {
    const customName = normalizeNickname(names?.[idx] ?? '');
    const customAvatar = avatars?.[idx]?.trim();
    const customClientId = clientIds?.[idx]?.trim();
    return {
      id: `p_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
      name: customName || `玩家${idx + 1}`,
      color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
      active: true,
      ...(customAvatar ? { avatarUrl: customAvatar } : {}),
      ...(customClientId ? { clientId: customClientId } : {})
    };
  });
}

export function createSession(input: {
  title?: string;
  playerCount?: number;
  playerNames?: string[];
  playerAvatars?: string[];
  playerClientIds?: string[];
  players?: ScorePlayer[];
  initialScore?: number;
  quickSteps?: number[];
  hostClientId: string;
}): ScoreSession {
  const now = Date.now();
  const players =
    input.players && input.players.length >= MIN_PLAYERS
      ? input.players.map((p, idx) => ({
          ...p,
          color: p.color || PLAYER_COLORS[idx % PLAYER_COLORS.length],
          active: p.active ?? true
        }))
      : createDefaultPlayers(
          input.playerCount ?? (input.playerNames?.length || 4),
          input.playerNames,
          input.playerAvatars,
          input.playerClientIds
        );

  const steps =
    input.quickSteps && input.quickSteps.length > 0
      ? input.quickSteps.filter((n) => Number.isFinite(n) && n > 0).slice(0, 4)
      : DEFAULT_QUICK_STEPS.slice();

  return {
    id: generateId('sb'),
    roomCode: null,
    title: (input.title || '').trim() || '朋友聚会计分',
    initialScore: Number.isFinite(input.initialScore) ? roundScore(Number(input.initialScore)) : 0,
    quickSteps: steps.length > 0 ? steps : DEFAULT_QUICK_STEPS.slice(),
    players,
    events: [],
    syncMode: 'local',
    hostClientId: input.hostClientId,
    createdAt: now,
    updatedAt: now,
    archived: false
  };
}

/**
 * 幂等合并本地与远端事件流（按 id 去重，按 createdAt + id 确定性排序）
 */
export function mergeEvents(localEvents: ScoreEvent[], remoteEvents: ScoreEvent[]): ScoreEvent[] {
  const map = new Map<string, ScoreEvent>();
  for (const ev of localEvents) {
    map.set(ev.id, ev);
  }
  for (const ev of remoteEvents) {
    map.set(ev.id, ev);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * 按 player.id 无冲突合并玩家列表：
 * - 删除玩家采用 tombstone（active: false）而非物理删除，因此仅存在于本地的玩家必然是并发新加入的玩家，不会被远端覆盖丢失
 * - 远端缺少头像（如局域网 UDP 裁剪了大 base64）时自动保留本地头像
 * - 返回 hasLocalOnlyPlayers 以便调用方在检测到远端遗漏本地新玩家时自动回写并集（自愈收敛）
 */
export function mergePlayers(
  localPlayers: ScorePlayer[],
  remotePlayers: ScorePlayer[]
): { players: ScorePlayer[]; hasLocalOnlyPlayers: boolean } {
  const localById = new Map<string, ScorePlayer>();
  for (const lp of localPlayers) {
    if (lp && lp.id) localById.set(lp.id, lp);
  }

  const merged: ScorePlayer[] = [];
  const seenIds = new Set<string>();

  for (const rp of remotePlayers) {
    if (!rp || !rp.id || seenIds.has(rp.id)) continue;
    seenIds.add(rp.id);
    const lp = localById.get(rp.id);
    if (lp) {
      merged.push({
        ...rp,
        avatarUrl: rp.avatarUrl || lp.avatarUrl,
        clientId: rp.clientId || lp.clientId
      });
    } else {
      merged.push({ ...rp });
    }
  }

  let hasLocalOnlyPlayers = false;
  for (const lp of localPlayers) {
    if (!lp || !lp.id || seenIds.has(lp.id)) continue;
    seenIds.add(lp.id);
    merged.push({ ...lp });
    hasLocalOnlyPlayers = true;
  }

  return { players: merged, hasLocalOnlyPlayers };
}

export function describeEvent(event: ScoreEvent, playerMap: Record<string, ScorePlayer>): string {
  const getName = (id: string) => playerMap[id]?.name || '已移除玩家';
  const noteSuffix = event.note ? ` · ${event.note}` : '';

  switch (event.type) {
    case 'delta':
      return `${getName(event.playerId)} ${formatSignedScore(event.amount)}${noteSuffix}`;
    case 'transfer': {
      const fromNames = event.fromPlayerIds.map(getName).join('、');
      const total = roundScore(event.amountPerFrom * event.fromPlayerIds.length);
      if (event.fromPlayerIds.length > 1) {
        return `${fromNames} → ${getName(event.toPlayerId)} 各 ${formatScoreNumber(
          event.amountPerFrom
        )}（共 ${formatScoreNumber(total)}）${noteSuffix}`;
      }
      return `${fromNames} → ${getName(event.toPlayerId)} ${formatScoreNumber(
        event.amountPerFrom
      )}${noteSuffix}`;
    }
    case 'batch': {
      const parts = Object.entries(event.deltas)
        .filter(([, v]) => v !== 0)
        .map(([pid, v]) => `${getName(pid)}${formatSignedScore(v)}`);
      return `批量记分：${parts.join('，') || '无变动'}${noteSuffix}`;
    }
    case 'reset':
      return `清零重开一轮${noteSuffix}`;
    case 'undo':
      return `撤销了一笔记录`;
  }
}

/**
 * 贪心最少转账次数结算算法（基于每位玩家相对初始分的净盈亏 deltaFromInitial）
 */
export function computeSettlement(standings: PlayerStanding[]): SettlementTransfer[] {
  const debtors: Array<{ id: string; name: string; remain: number }> = [];
  const creditors: Array<{ id: string; name: string; remain: number }> = [];

  for (const s of standings) {
    const net = roundScore(s.deltaFromInitial);
    if (net < -0.001) {
      debtors.push({ id: s.player.id, name: s.player.name, remain: roundScore(-net) });
    } else if (net > 0.001) {
      creditors.push({ id: s.player.id, name: s.player.name, remain: net });
    }
  }

  debtors.sort((a, b) => b.remain - a.remain);
  creditors.sort((a, b) => b.remain - a.remain);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const amt = roundScore(Math.min(d.remain, c.remain));

    if (amt > 0.001) {
      transfers.push({
        fromId: d.id,
        fromName: d.name,
        toId: c.id,
        toName: c.name,
        amount: amt
      });
    }

    d.remain = roundScore(d.remain - amt);
    c.remain = roundScore(c.remain - amt);

    if (d.remain <= 0.001) i += 1;
    if (c.remain <= 0.001) j += 1;
  }

  return transfers;
}

/**
 * 根据会话与流水事件重放派生完整计分板状态
 */
export function computeBoardState(session: ScoreSession): BoardState {
  const ordered = mergeEvents(session.events, []);
  const undoneIds = new Set<string>();
  for (const ev of ordered) {
    if (ev.type === 'undo') {
      undoneIds.add(ev.targetEventId);
    }
  }

  // 找到最后一个未被撤销的 reset 事件位置
  let startIdx = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const ev = ordered[i];
    if (ev.type === 'reset' && !undoneIds.has(ev.id)) {
      startIdx = i + 1;
      break;
    }
  }

  const scoreMap: Record<string, number> = {};
  const playerMap: Record<string, ScorePlayer> = {};
  for (const p of session.players) {
    scoreMap[p.id] = session.initialScore;
    playerMap[p.id] = p;
  }

  let activeEventCount = 0;
  let lastUndoableEventId: string | null = null;

  for (let i = startIdx; i < ordered.length; i++) {
    const ev = ordered[i];
    if (ev.type === 'undo' || undoneIds.has(ev.id)) continue;

    if (ev.type === 'delta') {
      if (scoreMap[ev.playerId] === undefined) scoreMap[ev.playerId] = session.initialScore;
      scoreMap[ev.playerId] = roundScore(scoreMap[ev.playerId] + ev.amount);
      activeEventCount += 1;
      lastUndoableEventId = ev.id;
    } else if (ev.type === 'transfer') {
      const per = roundScore(ev.amountPerFrom);
      const validFroms = ev.fromPlayerIds.filter((fid) => fid !== ev.toPlayerId);
      if (validFroms.length > 0 && per !== 0) {
        for (const fid of validFroms) {
          if (scoreMap[fid] === undefined) scoreMap[fid] = session.initialScore;
          scoreMap[fid] = roundScore(scoreMap[fid] - per);
        }
        if (scoreMap[ev.toPlayerId] === undefined) scoreMap[ev.toPlayerId] = session.initialScore;
        scoreMap[ev.toPlayerId] = roundScore(scoreMap[ev.toPlayerId] + per * validFroms.length);
        activeEventCount += 1;
        lastUndoableEventId = ev.id;
      }
    } else if (ev.type === 'batch') {
      for (const [pid, delta] of Object.entries(ev.deltas)) {
        if (!Number.isFinite(delta) || delta === 0) continue;
        if (scoreMap[pid] === undefined) scoreMap[pid] = session.initialScore;
        scoreMap[pid] = roundScore(scoreMap[pid] + delta);
      }
      activeEventCount += 1;
      lastUndoableEventId = ev.id;
    }
  }

  // 如果当前轮次无操作但之前有 reset，允许撤销最近一次 reset 找回上一轮分数
  if (!lastUndoableEventId && startIdx > 0) {
    const resetEv = ordered[startIdx - 1];
    if (resetEv && resetEv.type === 'reset' && !undoneIds.has(resetEv.id)) {
      lastUndoableEventId = resetEv.id;
    }
  }

  const activePlayers = session.players.filter((p) => p.active);
  const sortedScores = activePlayers
    .map((p) => scoreMap[p.id] ?? session.initialScore)
    .sort((a, b) => b - a);
  const topScore = sortedScores.length > 0 ? sortedScores[0] : session.initialScore;
  const hasAnyDiff = sortedScores.some((s) => s !== topScore);

  const standings: PlayerStanding[] = activePlayers.map((player) => {
    const score = scoreMap[player.id] ?? session.initialScore;
    const rank = sortedScores.findIndex((s) => s === score) + 1;
    return {
      player,
      score,
      deltaFromInitial: roundScore(score - session.initialScore),
      rank,
      isLeader: hasAnyDiff && score === topScore
    };
  });

  const netDeltaSum = roundScore(standings.reduce((acc, s) => acc + s.deltaFromInitial, 0));
  const isZeroSum = Math.abs(netDeltaSum) <= 0.001;
  const settlement = computeSettlement(standings);

  const history: HistoryRow[] = [];
  for (let i = ordered.length - 1; i >= 0; i--) {
    const ev = ordered[i];
    if (ev.type === 'undo') continue;
    const isUndone = undoneIds.has(ev.id);
    const inCurrentRound = i >= startIdx || (i === startIdx - 1 && ev.type === 'reset');
    history.push({
      event: ev,
      summary: describeEvent(ev, playerMap),
      isUndone,
      canUndo: !isUndone && inCurrentRound
    });
  }

  return {
    standings,
    scoreMap,
    activeEventCount,
    history,
    lastUndoableEventId,
    netDeltaSum,
    isZeroSum,
    settlement
  };
}

/**
 * 紧凑分享快照（供纯本地模式下微信卡片分享战绩 / 交接账本）
 */
export interface SharedSessionSnapshot {
  v: 1;
  t: string;
  init: number;
  steps: number[];
  p: Array<[string, string, string] | [string, string, string, string]>; // [id, name, color, avatarUrl?]
  s: Record<string, number>; // playerId -> currentScore
}

export function encodeSessionSnapshot(session: ScoreSession): string {
  const board = computeBoardState(session);
  const payload: SharedSessionSnapshot = {
    v: 1,
    t: session.title.slice(0, 16),
    init: session.initialScore,
    steps: session.quickSteps.slice(0, 4),
    p: session.players
      .filter((p) => p.active)
      .map((p) => {
        // 仅保留短 HTTPS 头像链接，避免 base64 撑爆小程序分享路径长度
        const safeAvatar =
          p.avatarUrl && /^https?:\/\//i.test(p.avatarUrl) && p.avatarUrl.length <= 240
            ? p.avatarUrl
            : '';
        return safeAvatar
          ? [p.id, p.name.slice(0, 10), p.color, safeAvatar]
          : [p.id, p.name.slice(0, 10), p.color];
      }),
    s: {}
  };
  for (const st of board.standings) {
    payload.s[st.player.id] = st.score;
  }
  return encodeURIComponent(JSON.stringify(payload));
}

export function decodeSessionSnapshot(
  encoded: string,
  hostClientId: string
): ScoreSession | null {
  try {
    const raw = JSON.parse(decodeURIComponent(encoded)) as SharedSessionSnapshot;
    if (!raw || raw.v !== 1 || !Array.isArray(raw.p) || raw.p.length < MIN_PLAYERS) {
      return null;
    }
    const players: ScorePlayer[] = raw.p.map(([id, name, color, avatarUrl], idx) => ({
      id: id || `p_${idx + 1}`,
      name: name || `玩家${idx + 1}`,
      color: color || PLAYER_COLORS[idx % PLAYER_COLORS.length],
      active: true,
      ...(avatarUrl ? { avatarUrl } : {})
    }));
    const session = createSession({
      title: raw.t || '好友分享的计分',
      players,
      initialScore: Number(raw.init) || 0,
      quickSteps: Array.isArray(raw.steps) ? raw.steps : DEFAULT_QUICK_STEPS,
      hostClientId
    });
    const deltas: Record<string, number> = {};
    let hasNonZero = false;
    for (const p of players) {
      const target = Number(raw.s?.[p.id]);
      if (Number.isFinite(target)) {
        const diff = roundScore(target - session.initialScore);
        if (diff !== 0) {
          deltas[p.id] = diff;
          hasNonZero = true;
        }
      }
    }
    if (hasNonZero) {
      session.events.push({
        id: generateId('ev'),
        type: 'batch',
        deltas,
        actor: '导入快照',
        note: '来自好友分享',
        createdAt: Date.now()
      });
    }
    return session;
  } catch {
    return null;
  }
}
