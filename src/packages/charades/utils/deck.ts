/**
 * 比划词卡 — 词库聚合与「同场硬互斥 + 跨 5 局全局冷却」两阶段抽题调度器
 */

import { BUILTIN_DECKS, MIX_ALL_META, type BuiltinDeck } from '../data/wordbooks';
import { DECK_CLUSTERS } from '../data/clusters';
import {
  getAllDeckProgress,
  getCooldownState,
  getCustomDecks,
  saveCooldownState,
  saveDeckProgress
} from './storage';

/** 默认跨局相似词冷却局数：连续 5 场后续对局不会再出现同一语义簇 */
export const DEFAULT_COOLDOWN_ROUNDS = 5;

const STOP_CHARS = new Set([
  '的', '了', '一', '不', '在', '人', '有', '大', '小', '上', '下', '中', '来', '去', '出', '到',
  '着', '过', '个', '之', '以', '为', '而', '于', '与', '和', '打', '做', '看', '吃', '喝', '玩',
  '走', '跑', '开', '关', '拿', '放', '用', '被', '把', '给', '向', '从', '里', '外', '前', '后',
  '左', '右', '多', '少', '长', '短', '高', '低', '老', '新', '好', '坏', '天', '地', '自', '己',
  '相', '无', '可', '能', '要', '会', '就', '都', '很', '太', '真', '假', '全', '半', '双', '手',
  '三', '四', '五', '六', '七', '八', '九', '十', '百', '千', '万', '两', '东', '西', '南', '北'
]);

export interface WordEntry {
  word: string;
  subClusterId: number;
  macroClusterId: number;
  tokens: string[];
}

export interface ResolvedDeck {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  color: string;
  words: string[];
  isBuiltin: boolean;
  isMix?: boolean;
}

export interface DrawnWordResult {
  word: string;
  subClusterId: number;
  macroClusterId: number;
  remaining: number;
  total: number;
  reshuffled: boolean;
}

export interface RoundSampler {
  readonly roundSeq: number;
  readonly cooldownRounds: number;
  drawNext: () => DrawnWordResult;
}

export function extractSimilarityTokens(word: string): string[] {
  const clean = (word || '').trim();
  const tokens = new Set<string>();
  const chars: string[] = [];
  for (const ch of clean) {
    if (/[\u4e00-\u9fa5]/.test(ch) && !STOP_CHARS.has(ch)) {
      chars.push(ch);
    }
  }
  // 2~3 字短词提取实字，长词优先提取连续二字词组 + 首尾实字
  if (clean.length <= 3) {
    for (const ch of chars) tokens.add(ch);
  }
  for (let i = 0; i <= clean.length - 2; i++) {
    const bg = clean.slice(i, i + 2);
    if (/^[\u4e00-\u9fa5]{2}$/.test(bg) && !STOP_CHARS.has(bg[0]) && !STOP_CHARS.has(bg[1])) {
      tokens.add(bg);
    }
  }
  if (tokens.size === 0 && chars.length > 0) {
    tokens.add(chars[0]);
  }
  return Array.from(tokens);
}

export { shuffleIndices } from '@/shared/utils/shuffle';

export function getMixAllDeck(): ResolvedDeck {
  const seen = new Set<string>();
  const allWords: string[] = [];
  for (const deck of BUILTIN_DECKS) {
    for (const w of deck.words) {
      if (!seen.has(w)) {
        seen.add(w);
        allWords.push(w);
      }
    }
  }
  return {
    ...MIX_ALL_META,
    words: allWords,
    isBuiltin: true,
    isMix: true
  };
}

export function getBuiltinDecks(): ResolvedDeck[] {
  return BUILTIN_DECKS.map((d: BuiltinDeck) => ({ ...d, isBuiltin: true }));
}

export function getDeckById(deckId: string): ResolvedDeck | null {
  if (deckId === MIX_ALL_META.id) {
    return getMixAllDeck();
  }
  const builtin = BUILTIN_DECKS.find((d) => d.id === deckId);
  if (builtin) {
    return { ...builtin, isBuiltin: true };
  }
  const custom = getCustomDecks().find((d) => d.id === deckId);
  if (custom) {
    return {
      ...custom,
      subtitle: '自定义词包',
      isBuiltin: false
    };
  }
  return null;
}

/**
 * 构建带语义簇元信息的词条列表（内置词库直读离线聚类表，自定义词包按词素即时归簇）
 */
export function resolveDeckEntries(deckId: string, customWords?: string[]): WordEntry[] {
  if (deckId === MIX_ALL_META.id) {
    const seen = new Set<string>();
    const entries: WordEntry[] = [];
    for (const deck of BUILTIN_DECKS) {
      const cluster = DECK_CLUSTERS[deck.id];
      for (let i = 0; i < deck.words.length; i++) {
        const w = deck.words[i];
        if (seen.has(w)) continue;
        seen.add(w);
        entries.push({
          word: w,
          subClusterId: cluster?.sub[i] ?? 0,
          macroClusterId: cluster?.macro[i] ?? 0,
          tokens: extractSimilarityTokens(w)
        });
      }
    }
    return entries;
  }

  const builtin = BUILTIN_DECKS.find((d) => d.id === deckId);
  if (builtin) {
    const cluster = DECK_CLUSTERS[builtin.id];
    return builtin.words.map((word, i) => ({
      word,
      subClusterId: cluster?.sub[i] ?? i + 1,
      macroClusterId: cluster?.macro[i] ?? 0,
      tokens: extractSimilarityTokens(word)
    }));
  }

  // 自定义词包或测试词数组：使用负号区间簇 ID，避免与内置簇冲突
  const words = customWords ?? getCustomDecks().find((d) => d.id === deckId)?.words ?? [];
  return words.map((word, i) => ({
    word,
    subClusterId: -(i + 1),
    macroClusterId: 0,
    tokens: extractSimilarityTokens(word)
  }));
}

/**
 * 查询某内置词条对应的离线细簇 ID（供测试与诊断使用）
 */
export function getWordSubClusterId(deckId: string, word: string): number | null {
  const entries = resolveDeckEntries(deckId);
  const found = entries.find((e) => e.word === word);
  return found ? found.subClusterId : null;
}

/**
 * 创建一局专用的约束抽题调度器：
 * - 每开一局全局 roundSeq + 1
 * - 同场硬约束：同一 subClusterId 绝不重复出现；相邻题尽量不同 macroClusterId
 * - 跨场冷却：默认 5 局内（含上一局往前共 5 局）同一 subClusterId 绝不再次出现
 * - 两阶段采样：先在合法细簇里均匀选簇，再在簇内未抽词里均匀选词（防止大簇刷屏）
 */
export function createRoundSampler(
  deckId: string,
  options?: {
    words?: string[];
    cooldownRounds?: number;
    rng?: () => number;
  }
): RoundSampler {
  const cooldownRounds = options?.cooldownRounds ?? DEFAULT_COOLDOWN_ROUNDS;
  const rand = typeof options?.rng === 'function' ? options.rng : Math.random;
  const entries = resolveDeckEntries(deckId, options?.words);
  const isCustom = entries.length > 0 && entries[0].subClusterId < 0;

  // 新开一局：全局递增局号并立刻持久化
  const cooldownState = getCooldownState();
  const currentRoundSeq = cooldownState.roundSeq + 1;
  cooldownState.roundSeq = currentRoundSeq;
  saveCooldownState(cooldownState);

  // 加载当前词库已抽过的词集合
  const allProgress = getAllDeckProgress();
  const savedProgress = allProgress[deckId];
  let usedWords = new Set<string>(
    savedProgress && savedProgress.wordCount === entries.length && Array.isArray(savedProgress.usedWords)
      ? savedProgress.usedWords
      : []
  );
  let lastWord = savedProgress?.lastWord;

  // 本局内部状态
  const usedSubClustersInRound = new Set<number>();
  const usedTokensInRound = new Set<string>();
  let lastMacroCluster: number | null = null;

  function pickRandom<T>(arr: T[]): T {
    return arr[Math.floor(rand() * arr.length)];
  }

  function hasTokenCollisionWithRound(entry: WordEntry): boolean {
    for (const tok of entry.tokens) {
      if (usedTokensInRound.has(tok)) return true;
    }
    return false;
  }

  function hasTokenInCooldown(entry: WordEntry, windowRounds: number): boolean {
    if (windowRounds <= 0) return false;
    for (const tok of entry.tokens) {
      const last = cooldownState.tokenLastRound[tok];
      if (last !== undefined && currentRoundSeq - last <= windowRounds) {
        return true;
      }
    }
    return false;
  }

  function isSubInCooldown(subId: number, windowRounds: number): boolean {
    if (windowRounds <= 0 || subId < 0) return false;
    const last = cooldownState.subLastRound[subId];
    return last !== undefined && currentRoundSeq - last <= windowRounds;
  }

  function selectFromPool(
    pool: WordEntry[],
    enforceRoundMutex: boolean,
    minCooldownWindow = 0
  ): WordEntry | null {
    // 按 subClusterId 分桶，保证两阶段均匀采样（先选簇，再选词）
    const buildBuckets = (
      windowRounds: number,
      avoidMacroStreak: boolean,
      avoidTokenCollision: boolean
    ): Map<number, WordEntry[]> => {
      const buckets = new Map<number, WordEntry[]>();
      for (const entry of pool) {
        if (enforceRoundMutex && usedSubClustersInRound.has(entry.subClusterId)) continue;
        if (isSubInCooldown(entry.subClusterId, windowRounds)) continue;
        if (avoidMacroStreak && lastMacroCluster !== null && entry.macroClusterId === lastMacroCluster) {
          continue;
        }
        if (avoidTokenCollision) {
          if (hasTokenCollisionWithRound(entry)) continue;
          if (isCustom && hasTokenInCooldown(entry, windowRounds)) continue;
        }
        let list = buckets.get(entry.subClusterId);
        if (!list) {
          list = [];
          buckets.set(entry.subClusterId, list);
        }
        list.push(entry);
      }
      return buckets;
    };

    const pickFromBuckets = (buckets: Map<number, WordEntry[]>): WordEntry | null => {
      if (buckets.size === 0) return null;
      let clusterIds = Array.from(buckets.keys());
      // 跨轮无缝衔接：避免新一轮第一词恰好等于上一轮最后一词
      if (lastWord && clusterIds.length > 1) {
        const nonRepeatClusters = clusterIds.filter((cid) => {
          const list = buckets.get(cid)!;
          return list.length > 1 || list[0].word !== lastWord;
        });
        if (nonRepeatClusters.length > 0) {
          clusterIds = nonRepeatClusters;
        }
      }
      const chosenCluster = pickRandom(clusterIds);
      const candidates = buckets.get(chosenCluster)!;
      if (candidates.length > 1 && lastWord) {
        const nonRepeat = candidates.filter((c) => c.word !== lastWord);
        if (nonRepeat.length > 0) return pickRandom(nonRepeat);
      }
      return pickRandom(candidates);
    };

    // Tier 0: 严格同场互斥 + 完整 N 局冷却 + 大簇防连出 + 词素防撞
    let picked = pickFromBuckets(buildBuckets(cooldownRounds, true, true));
    if (picked) return picked;

    // Tier 1: 放宽大簇防连出（仍严格守住同场互斥 + 完整 N 局冷却 + 词素防撞）
    picked = pickFromBuckets(buildBuckets(cooldownRounds, false, true));
    if (picked) return picked;

    // Tier 2: 放宽词素防撞（对内置词库仍严格守住同场细簇互斥 + 完整 N 局冷却）
    picked = pickFromBuckets(buildBuckets(cooldownRounds, false, false));
    if (picked) return picked;

    // Tier 3: 仅在允许降级冷却时，逐步缩短冷却窗口 k-1 -> minCooldownWindow（仍守住同场互斥）
    for (let k = cooldownRounds - 1; k >= minCooldownWindow; k--) {
      picked = pickFromBuckets(buildBuckets(k, false, false));
      if (picked) return picked;
    }

    return null;
  }

  function drawNext(): DrawnWordResult {
    if (entries.length === 0) {
      return {
        word: '词库为空',
        subClusterId: 0,
        macroClusterId: 0,
        remaining: 0,
        total: 0,
        reshuffled: false
      };
    }

    let reshuffled = false;
    let unusedPool = entries.filter((e) => !usedWords.has(e.word));

    if (unusedPool.length === 0) {
      usedWords = new Set<string>();
      unusedPool = entries.slice();
      reshuffled = true;
    }

    // 优先在未抽词池里严格守住完整 N 局冷却（不轻易牺牲冷却去凑剩余大簇）
    let chosen = selectFromPool(unusedPool, true, cooldownRounds);

    // 若未抽词池已无满足完整 N 局冷却的簇，优先开启新一轮词池，严守 5 局零相似撞车
    if (!chosen && usedWords.size > 0) {
      usedWords = new Set<string>();
      unusedPool = entries.slice();
      reshuffled = true;
      chosen = selectFromPool(unusedPool, true, cooldownRounds);
    }

    // 仅当词库总簇数确实不足以支撑完整 N 局冷却（如小体积自定义词包）时，再平滑降级冷却窗口
    if (!chosen) {
      chosen = selectFromPool(unusedPool, true, 0);
    }

    // 极端兜底（仅当自定义词包总词数 < 单局已抽题数）
    if (!chosen) {
      const nonImmediate = unusedPool.filter((e) => e.word !== lastWord);
      chosen = pickRandom(nonImmediate.length > 0 ? nonImmediate : unusedPool);
    }

    // 更新本局状态与持久化冷却表
    usedWords.add(chosen.word);
    lastWord = chosen.word;
    usedSubClustersInRound.add(chosen.subClusterId);
    for (const tok of chosen.tokens) {
      usedTokensInRound.add(tok);
      cooldownState.tokenLastRound[tok] = currentRoundSeq;
    }
    if (chosen.subClusterId > 0) {
      cooldownState.subLastRound[chosen.subClusterId] = currentRoundSeq;
    }
    lastMacroCluster = chosen.macroClusterId;

    saveCooldownState(cooldownState);
    saveDeckProgress(deckId, {
      usedWords: Array.from(usedWords),
      wordCount: entries.length,
      lastWord
    });

    return {
      word: chosen.word,
      subClusterId: chosen.subClusterId,
      macroClusterId: chosen.macroClusterId,
      remaining: Math.max(0, entries.length - usedWords.size),
      total: entries.length,
      reshuffled
    };
  }

  return {
    roundSeq: currentRoundSeq,
    cooldownRounds,
    drawNext
  };
}

/**
 * 单次抽题便捷函数（兼容旧调用方）
 */
export function drawNextWord(
  deckId: string,
  words: string[],
  rng?: () => number
): DrawnWordResult {
  const sampler = createRoundSampler(deckId, { words, cooldownRounds: 0, rng });
  return sampler.drawNext();
}

export function getWordFontSizeVh(word: string): number {
  const len = (word || '').length;
  if (len <= 3) return 26;
  if (len === 4) return 22;
  if (len <= 6) return 17;
  if (len <= 8) return 13.5;
  return 11;
}

export function formatTimerDisplay(sec: number): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(min).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationLabel(sec: number): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return `${s}秒`;
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${min}分钟` : `${min}分${rem}秒`;
}

export function getScoreBadge(correctCount: number, totalCount: number): { title: string; desc: string } {
  if (totalCount === 0) {
    return { title: '热身完毕', desc: '还没来得及出题，再来一局试试吧！' };
  }
  const rate = correctCount / totalCount;
  if (correctCount >= 12 || (correctCount >= 8 && rate >= 0.85)) {
    return { title: '默契天花板', desc: '眼神一秒读懂，全场最佳拍档！' };
  }
  if (correctCount >= 6 || rate >= 0.65) {
    return { title: '灵魂搭档', desc: '配合相当丝滑，继续保持节奏！' };
  }
  if (correctCount >= 3) {
    return { title: '喜剧人本色', desc: '虽然偶尔卡壳，但节目效果拉满！' };
  }
  return { title: '气氛担当', desc: '答对不重要，大家笑开心就值了！' };
}
