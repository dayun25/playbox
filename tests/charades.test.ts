import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import { BUILTIN_DECKS } from '@/packages/charades/data/wordbooks';
import { parseBatchWords, validateDeckInput } from '@/packages/charades/utils/validator';
import {
  clampDuration,
  clearCooldownState,
  clearDeckProgress,
  deleteCustomDeck,
  getSettings,
  saveSettings,
  upsertCustomDeck
} from '@/packages/charades/utils/storage';
import {
  createRoundSampler,
  DEFAULT_COOLDOWN_ROUNDS,
  drawNextWord,
  formatDurationLabel,
  formatTimerDisplay,
  getDeckById,
  getMixAllDeck,
  getWordSubClusterId
} from '@/packages/charades/utils/deck';
import { createTiltDetector, STATES } from '@/packages/charades/utils/motion';
import { clearMemoryStorage } from '@/shared/utils/storage';

describe('比划词卡核心逻辑', () => {
  beforeEach(() => {
    clearMemoryStorage();
  });

  it('保留有固定说法的长词，排除生硬拼接的动作', () => {
    const life = getDeckById('life')!.words;
    expect(life).toEqual(expect.arrayContaining(['变魔术', '太阳能热水器', '老狼老狼几点了']));
    expect(life).toEqual(expect.arrayContaining(['擦脸', '切鱼片', '称体重']));
    const idioms = getDeckById('idioms')!.words;
    expect(idioms).toEqual(expect.arrayContaining(['三天打鱼两天晒网', '九牛二虎之力', '冰冻三尺非一日之寒']));
    expect(getDeckById('entertainment')!.words).toEqual(expect.arrayContaining(['武松打虎', '二人转', '忍者跑']));
    expect(getDeckById('nature')!.words).toContain('死海');
    const all = new Set(getMixAllDeck().words);
    for (const word of ['猜牌魔术', '卷尺缩手', '洗沟叹气', '夹衣夹', '擦毛巾', '片鱼片',
      '九牛二虎', '冰冻三尺', '二人转转手绢', '鸣人忍者跑', '死海漂浮',
      '盖聂', '坂田银时', '卫庄', '黑崎一护', '草薙京', '神罗天征', '伏羲琴',
      '保加利亚蹲', '脉冲星', '避坑落井']) {
      expect(all.has(word)).toBe(false);
    }
  });

  it('内置词库数据完整且全局无重复', () => {
    expect(BUILTIN_DECKS.length).toBe(4);
    let total = 0;
    const globalSeen = new Map<string, string>();
    const duplicates: string[] = [];

    for (const d of BUILTIN_DECKS) {
      expect(d.id && d.title && d.color && d.emoji).toBeTruthy();
      expect(d.words.length).toBeGreaterThanOrEqual(1500);
      const unique = new Set(d.words.map((w) => w.trim()).filter(Boolean));
      expect(unique.size).toBe(d.words.length);
      for (const w of d.words) {
        if (globalSeen.has(w)) {
          duplicates.push(`${w} (${globalSeen.get(w)} & ${d.id})`);
        } else {
          globalSeen.set(w, d.id);
        }
      }
      total += d.words.length;
    }

    expect(duplicates).toEqual([]);
    const mix = getMixAllDeck();
    expect(mix.words.length).toBe(total);
    expect(total).toBeGreaterThanOrEqual(5000);
  });

  it('自定义词条批量解析、清洗、去重与截断', () => {
    const res = parseBatchWords(
      '1. 老板画大饼\n2、带薪摸鱼，带薪摸鱼\n- 准点下班；  \n超长测试词条超过十六个字符应该被自动截断处理'
    );
    expect(res.words).toEqual([
      '老板画大饼',
      '带薪摸鱼',
      '准点下班',
      '超长测试词条超过十六个字符应该被'
    ]);
    expect(res.duplicateCount).toBe(1);
    expect(res.truncatedCount).toBe(1);

    expect(validateDeckInput('', res.words).valid).toBe(false);
    expect(validateDeckInput('团建', ['一', '二']).valid).toBe(false);
    expect(validateDeckInput('团建', res.words).valid).toBe(true);
  });

  it('不重复抽题队列与跨轮衔接防重复', () => {
    const words = ['甲', '乙', '丙', '丁'];
    const id = 'test_deck_nonrepeat';
    clearDeckProgress(id);

    const firstRound: string[] = [];
    for (let i = 0; i < words.length; i++) {
      firstRound.push(drawNextWord(id, words).word);
    }
    expect(new Set(firstRound).size).toBe(4);

    const nextFirst = drawNextWord(id, words);
    expect(nextFirst.reshuffled).toBe(true);
    expect(nextFirst.word).not.toBe(firstRound[firstRound.length - 1]);
  });

  it('自定义词库本地存储 CRUD', () => {
    const created = upsertCustomDeck({
      title: '测试内部梗',
      words: ['梗一', '梗二', '梗三']
    });
    expect(created.id.startsWith('custom_')).toBe(true);
    expect(getDeckById(created.id)?.title).toBe('测试内部梗');

    upsertCustomDeck({
      id: created.id,
      title: '测试内部梗V2',
      words: ['梗一', '梗二', '梗三', '梗四']
    });
    expect(getDeckById(created.id)?.words.length).toBe(4);

    deleteCustomDeck(created.id);
    expect(getDeckById(created.id)).toBeNull();
  });

  it('体感翻转四态机：防抖、防连跳、回正解锁与方向反转', () => {
    const det = createTiltDetector({
      triggerThreshold: 0.7,
      returnThreshold: 0.35,
      holdMs: 120,
      feedbackMs: 750,
      smoothingAlpha: 1.0,
      invertTilt: false
    });

    expect(det.feed(0.85, 100).event).toBeNull();
    expect(det.feed(0.85, 160).event).toBeNull();
    expect(det.feed(0.1, 180).state).toBe(STATES.READY);

    expect(det.feed(0.85, 200).event).toBeNull();
    const trigger = det.feed(0.85, 330);
    expect(trigger.event).toBe('correct');
    expect(trigger.state).toBe(STATES.FEEDBACK);

    expect(det.completeFeedback()).toBe(STATES.WAIT_RETURN);
    expect(det.feed(0.9, 1200).event).toBeNull();
    expect(det.feed(0.9, 1500).state).toBe(STATES.WAIT_RETURN);

    expect(det.feed(0.15, 1600).state).toBe(STATES.READY);

    expect(det.feed(-0.85, 1700).event).toBeNull();
    expect(det.feed(-0.85, 1830).event).toBe('skip');

    const inv = createTiltDetector({ smoothingAlpha: 1.0, holdMs: 100, invertTilt: true });
    inv.feed(-0.85, 0);
    expect(inv.feed(-0.85, 120).event).toBe('correct');
  });

  it('自定义时长约束（15秒 ~ 10分钟）与倒计时格式化', () => {
    expect(clampDuration(5)).toBe(15);
    expect(clampDuration(600)).toBe(600);
    expect(clampDuration(999)).toBe(600);
    expect(clampDuration(Number.NaN)).toBe(90);

    const saved = saveSettings({ duration: 720 });
    expect(saved.duration).toBe(600);
    expect(getSettings().duration).toBe(600);

    expect(formatTimerDisplay(9)).toBe('9s');
    expect(formatTimerDisplay(59)).toBe('59s');
    expect(formatTimerDisplay(60)).toBe('01:00');
    expect(formatTimerDisplay(90)).toBe('01:30');
    expect(formatTimerDisplay(600)).toBe('10:00');

    expect(formatDurationLabel(45)).toBe('45秒');
    expect(formatDurationLabel(120)).toBe('2分钟');
    expect(formatDurationLabel(90)).toBe('1分30秒');
    expect(formatDurationLabel(600)).toBe('10分钟');
  });

  it('本地 5 个 WAV 音效文件位于 src/static/audio 且格式合法', () => {
    const audioDir = path.resolve(__dirname, '../src/static/audio');
    const files = ['countdown.wav', 'correct.wav', 'skip.wav', 'tick.wav', 'finish.wav'];
    for (const f of files) {
      const buf = fs.readFileSync(path.join(audioDir, f));
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii')).toBe('WAVE');
      expect(buf.length).toBeGreaterThan(1000);
      expect(buf.length).toBeLessThan(100 * 1024);
    }
  });

  it('高相似词组（洗漱系列等）准确归入同一语义细簇', () => {
    const washWords = ['刷牙', '挤牙膏', '漱口', '洗脸', '擦脸', '照镜子', '梳头', '吹头发', '刮胡子'];
    const clusterIds = new Set(washWords.map((w) => getWordSubClusterId('life', w)));
    expect(clusterIds.size).toBe(1);
    expect(clusterIds.has(null)).toBe(false);

    const basketballWords = ['投篮', '扣篮', '三步上篮', '运球', '盖帽', '抢篮板'];
    expect(new Set(basketballWords.map((w) => getWordSubClusterId('life', w))).size).toBe(1);

    const dogWords = ['哈士奇', '柯基', '金毛犬', '泰迪犬', '藏獒'];
    expect(new Set(dogWords.map((w) => getWordSubClusterId('nature', w))).size).toBe(1);

    const xiyouWords = ['孙悟空', '猪八戒', '唐僧', '紧箍咒', '金箍棒', '三打白骨精'];
    expect(new Set(xiyouWords.map((w) => getWordSubClusterId('entertainment', w))).size).toBe(1);
  });

  it('同场严格禁相似 + 跨 5 局全局冷却（全词库大规模连续模拟零冲突）', () => {
    expect(DEFAULT_COOLDOWN_ROUNDS).toBe(5);
    const decks = ['life', 'idioms', 'entertainment', 'nature', 'mix_all'];

    for (const deckId of decks) {
      clearMemoryStorage();
      clearCooldownState();
      const lastSeenRound = new Map<number, number>();

      // 连续模拟 30 场游戏，每场抽 16 题
      for (let r = 1; r <= 30; r++) {
        const sampler = createRoundSampler(deckId, { cooldownRounds: 5 });
        const roundClusters = new Set<number>();

        for (let q = 0; q < 16; q++) {
          const picked = sampler.drawNext();
          // 1. 同一场内绝不允许出现同一个 subClusterId
          expect(roundClusters.has(picked.subClusterId)).toBe(false);
          roundClusters.add(picked.subClusterId);

          // 2. 前后 5 场内绝不允许再次出现同一个 subClusterId
          const prevRound = lastSeenRound.get(picked.subClusterId);
          if (prevRound !== undefined) {
            expect(sampler.roundSeq - prevRound).toBeGreaterThan(5);
          }
          lastSeenRound.set(picked.subClusterId, sampler.roundSeq);
        }
      }
    }
  });

  it('跨词库切换（如生活百科 -> 全部大乱斗）共享 5 局冷却池', () => {
    clearMemoryStorage();
    clearCooldownState();

    const r1 = createRoundSampler('life', { cooldownRounds: 5 });
    const round1Clusters = new Set<number>();
    for (let i = 0; i < 15; i++) {
      round1Clusters.add(r1.drawNext().subClusterId);
    }

    // 紧接着切到 mix_all 连玩 5 场，绝不会出现第 1 场的任何相似簇
    for (let next = 0; next < 5; next++) {
      const sampler = createRoundSampler('mix_all', { cooldownRounds: 5 });
      for (let i = 0; i < 15; i++) {
        const picked = sampler.drawNext();
        expect(round1Clusters.has(picked.subClusterId)).toBe(false);
      }
    }
  });
});
