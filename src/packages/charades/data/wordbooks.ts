/**
 * 内置词库聚合入口（位于比划词卡分包内，主包零负担）
 */

import lifeWords from './words/life';
import idiomWords from './words/idioms';
import entertainmentWords from './words/entertainment';
import natureWords from './words/nature';

export interface BuiltinDeck {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  color: string;
  words: string[];
  isBuiltin?: boolean;
  isMix?: boolean;
}

export const BUILTIN_DECKS: BuiltinDeck[] = [
  {
    id: 'life',
    title: '生活百科',
    subtitle: '动作 · 职业 · 运动 · 吃喝器物',
    emoji: '🏠',
    color: '#FFD644',
    words: lifeWords
  },
  {
    id: 'idioms',
    title: '经典成语',
    subtitle: '四字成语 · 长成语 · 俗语',
    emoji: '📜',
    color: '#FF8787',
    words: idiomWords
  },
  {
    id: 'entertainment',
    title: '影视文娱',
    subtitle: '影视 · 动漫 · 经典角色桥段',
    emoji: '🎬',
    color: '#7CC4FF',
    words: entertainmentWords
  },
  {
    id: 'nature',
    title: '自然万象',
    subtitle: '动物 · 植物 · 天象 · 地标奇观',
    emoji: '🌍',
    color: '#5EEAD4',
    words: natureWords
  }
];

export const MIX_ALL_META = {
  id: 'mix_all',
  title: '全部大乱斗',
  subtitle: '四大分类全部随机混洗',
  emoji: '🎲',
  color: '#FF9EBB'
};
