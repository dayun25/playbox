import { themes, questionsPerTheme, questionGroups } from '@/packages/party/topics';
import { voteResultText } from '@/packages/party/voteResult';
import { eliminatedLabel, isOlderSnapshot, mergeRoomUpdate, roomCheckInterval, type Room } from '@/packages/party/room';
import { decks } from '../supabase/functions/playbox/decks';
import { describe, expect, it } from 'vitest';
import { stories, soupThemes, storyIds, restoreOrder } from '@/packages/party/stories';
import { avatarSource, makeAvatarDataUri, partyAvatar, PRESET_AVATARS } from '@/shared/utils/avatars';

describe('聚会工具', () => {
  it('实时连接正常时对局中每 5 秒核对，等待室和终局每 30 秒核对', () => {
    expect(roomCheckInterval('playing')).toBe(5000);
    expect(roomCheckInterval('waiting')).toBe(30000);
    expect(roomCheckInterval('finished')).toBe(30000);
  });
  it('投票增量按座位覆盖，重复包不会多计，跨轮及名单不符时要求重读', () => {
    const room = { phase: 'playing', turn: 3, rosterTag: 'r', players: [
      { id:'a', alive:true, voted:false, avatar:'preset:7' },
      { id:'b', alive:true, voted:false, avatar:'preset:9' },
    ] } as Room;
    const delta = { turn:3, rosterTag:'r', etag:'next', votedIds:['b'] };
    const next = mergeRoomUpdate(room, delta);
    expect(next.players.map(p => p.voted)).toEqual([false, true]);
    expect(mergeRoomUpdate(next, delta)).toEqual(next);
    expect(mergeRoomUpdate(next, { ...next, cachedAvatars:true,
      players: next.players.slice().reverse().map(p => ({ ...p, avatar:undefined })) })
      .players.map(p => p.avatar)).toEqual(['preset:9','preset:7']);
    expect(() => mergeRoomUpdate(next, { ...delta, turn:4 })).toThrow();
    expect(() => mergeRoomUpdate(next, { ...delta, rosterTag:'old' })).toThrow();
    expect(() => mergeRoomUpdate(next, { ...delta, votedIds:['unknown'] })).toThrow();
  });
  it('出局标签遵守提示开关，不猜测多卧底局的身份', () => {
    const room = { spyCount:2 } as Room;
    const out = { alive:false, eliminatedRole:'卧底' } as Room['players'][number];
    expect(eliminatedLabel(out, room, true)).toBe('× 出局 · 卧底');
    expect(eliminatedLabel(out, room, false)).toBe('× 出局');
    expect(eliminatedLabel({ ...out, eliminatedRole:null }, room, true)).toBe('× 出局');
    expect(eliminatedLabel({ ...out, eliminatedRole:null }, { ...room, spyCount:1 }, true)).toBe('× 出局 · 平民');
  });
  it('同一轮已确认的票不能被旧状态撤销，新一轮允许清票', () => {
    const current = { code: '123456', me: 'a', turn: 3, phase: 'playing',
      players: [{ id: 'a', voted: false }, { id: 'b', voted: true }] } as Room;
    const missing = { ...current, players: current.players.map(p => ({ ...p, voted: !p.voted })) };
    expect(isOlderSnapshot(current, missing)).toBe(true);
    expect(isOlderSnapshot(current, { ...current, turn: 2 })).toBe(true);
    expect(isOlderSnapshot(current, { ...missing, turn: 4 })).toBe(false);
    expect(isOlderSnapshot(current, { ...current, players: [...current.players].reverse() })).toBe(false);
  });
  it('按本机设置显示出局身份，平票不提示身份', () => {
    const notice = '小明 出局';
    expect(voteResultText(notice, null, true)).toBe('小明 出局（平民）');
    expect(voteResultText(notice, null, true, '卧底')).toBe('小明 出局（卧底）');
    expect(voteResultText(notice, null, false, '卧底')).toBe(notice);
    expect(voteResultText(notice, '卧底', true)).toBe('小明 出局（平民）');
    expect(voteResultText(notice, '平民', true)).toBe('小明 出局（卧底）');
    expect(voteResultText(notice, '平民', false)).toBe(notice);
    const tie = '最高票平局，讨论后重新投票';
    expect(voteResultText(tie, null, true)).toBe(tie);
  });
  it('每个主题一百道完整的海龟汤，标题、汤面、提示和汤底均不重复', () => {
    expect(soupThemes).toHaveLength(4);
    expect(stories).toHaveLength(400);
    for (const theme of soupThemes) {
      expect(storyIds(theme)).toHaveLength(100);
    }
    for (const field of ['title', 'puzzle', 'hint', 'answer'] as const) {
      expect(new Set(stories.map((s) => s[field].trim())).size, field).toBe(stories.length);
    }
    for (const [index, story] of stories.entries()) {
      expect(story.id).toBe(index);
      expect(Object.values(story).every((value) => String(value).trim())).toBe(true);
    }
  });

  it('主题、难度和悬疑惊悚筛选能组合使用，旧题号仍对应相同主题', () => {
    for (const theme of soupThemes) {
      expect(storyIds(theme, '轻松')).toHaveLength(40);
      expect(storyIds(theme, '进阶')).toHaveLength(35);
      expect(storyIds(theme, '烧脑')).toHaveLength(25);
      expect(storyIds(theme, '烧脑', '常规')).toHaveLength(10);
      expect(storyIds(theme, '', '悬疑惊悚')).toHaveLength(15);
      expect(storyIds(theme, '', '常规')).toHaveLength(85);
    }
  });

  it('扩容后保留 10 题、40 题和单主题旧存档的题号与顺序', () => {
    expect(stories[0].title).toBe('迟到的掌声');
    expect(stories[9].title).toBe('两张车票');
    expect(stories[39].title).toBe('夜里的海浪');
    for (const theme of ['', ...soupThemes]) {
      const ids = storyIds(theme);
      for (const size of [10, 40]) {
        const prior = ids.filter((id) => id < size).reverse();
        const restored = restoreOrder(ids, prior, prior.length - 1, (rest) => rest.reverse());
        expect(restored.slice(0, prior.length)).toEqual(prior);
        expect(restored).toHaveLength(ids.length);
        expect(new Set(restored)).toEqual(new Set(ids));
      }
    }
  });

  it('无效进度回到选题页', () => {
    const ids = storyIds('');
    expect(restoreOrder(ids, [0, 0], 0, (x) => x)).toEqual([]);
    expect(restoreOrder(ids, [400], 0, (x) => x)).toEqual([]);
    expect(restoreOrder(ids, [1], 1, (x) => x)).toEqual([]);
  });

  it('预设头像用编号同步，微信缩略图可以还原', () => {
    for (const { emoji, bg } of PRESET_AVATARS) {
      const uri = makeAvatarDataUri(emoji, bg);
      expect(avatarSource(partyAvatar(uri))).toBe(uri);
    }
    const jpeg = 'data:image/jpeg;base64,/9j/2Q==';
    expect(avatarSource(partyAvatar(jpeg))).toBe(jpeg);
  });

  it('不发送本机地址，也不加载其他玩家提交的外部图片', () => {
    for (const url of [
      'wxfile://tmp/a.jpg',
      'https://example.invalid/a',
      'data:image/svg+xml;utf8,test',
    ]) {
      expect(partyAvatar(url)).toBe('');
      expect(avatarSource(url)).toBe('');
    }
    expect(avatarSource('preset:99')).toBe('');
  });
});

describe('谁是卧底题库', () => {
  it('选题分段连续覆盖 1～100 题，0 单独用于随机抽题', () => {
    expect(questionGroups.flatMap((group) => group.numbers)).toEqual(
      Array.from({ length: questionsPerTheme }, (_, i) => i + 1),
    );
  });

  it('四个主题各有 100 组，题号范围与客户端一致', () => {
    expect([...decks.keys()]).toEqual(themes);
    expect(themes).toHaveLength(4);
    expect(questionsPerTheme).toBe(100);
    for (const deck of decks.values()) expect(deck).toHaveLength(questionsPerTheme);
  });

  it('每组恰好两个词，全部主题无重复用词', () => {
    const seen = new Set<string>();
    for (const deck of decks.values()) {
      for (const pair of deck) {
        expect(pair).toHaveLength(2);
        expect(Array.from(pair[0]).length, pair.join('/')).toBe(Array.from(pair[1]).length);
        for (const word of pair) {
          expect(word.trim()).toBeTruthy();
          expect(seen.has(word), word).toBe(false);
          seen.add(word);
        }
      }
    }
    expect(seen.size).toBe(800);
  });
});
