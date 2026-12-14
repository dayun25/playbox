/**
 * 网页版 / 非微信端通用随机头像与随机昵称生成器
 * - 头像池：48 款精选萌趣 SVG 头像（轻量 Data URI，约 350 字节，跨端同步无压力）
 * - 昵称池：44 形容词 × 46 角色词（2000+ 组合）+ 24 个经典聚会昵称，极低撞名率
 */

export const PRESET_AVATARS = [
  // 萌宠动物
  { emoji: '🦊', bg: '#FFD233' },
  { emoji: '🐼', bg: '#E2E8F0' },
  { emoji: '🦁', bg: '#FDBA74' },
  { emoji: '🐸', bg: '#6EE7B7' },
  { emoji: '🐙', bg: '#F9A8D4' },
  { emoji: '🦄', bg: '#C4B5FD' },
  { emoji: '🐧', bg: '#93C5FD' },
  { emoji: '🐱', bg: '#FDE68A' },
  { emoji: '🐶', bg: '#FED7AA' },
  { emoji: '🐰', bg: '#FBCFE8' },
  { emoji: '🐻', bg: '#E9D5FF' },
  { emoji: '🐨', bg: '#CBD5E1' },
  { emoji: '🐯', bg: '#FCD34D' },
  { emoji: '🐷', bg: '#FECDD3' },
  { emoji: '🐮', bg: '#D1FAE5' },
  { emoji: '🐵', bg: '#FDE047' },
  { emoji: '🐥', bg: '#FEF08A' },
  { emoji: '🦉', bg: '#DDD6FE' },
  { emoji: '🐺', bg: '#BFDBFE' },
  { emoji: '🐹', bg: '#FFE4E6' },
  { emoji: '🦝', bg: '#BAE6FD' },
  { emoji: '🦦', bg: '#A7F3D0' },
  { emoji: '🦔', bg: '#FED7AA' },
  { emoji: '🐢', bg: '#86EFAC' },
  { emoji: '🐳', bg: '#7DD3FC' },
  { emoji: '🐬', bg: '#99F6E4' },
  { emoji: '🦖', bg: '#BEF264' },
  { emoji: '🦩', bg: '#F9A8D4' },
  { emoji: '🦥', bg: '#E7E5E4' },
  { emoji: '🐝', bg: '#FDE047' },
  { emoji: '🦋', bg: '#A5F3FC' },
  { emoji: '🦈', bg: '#93C5FD' },
  // 美食饮品
  { emoji: '🍓', bg: '#FECDD3' },
  { emoji: '🍑', bg: '#FED7AA' },
  { emoji: '🥑', bg: '#BBF7D0' },
  { emoji: '🍉', bg: '#FCA5A5' },
  { emoji: '🍩', bg: '#F5D0FE' },
  { emoji: '🧋', bg: '#FDE68A' },
  { emoji: '🍕', bg: '#FDBA74' },
  { emoji: '🍔', bg: '#FCD34D' },
  // 聚会娱乐 & 幸运符号
  { emoji: '🎲', bg: '#C7D2FE' },
  { emoji: '🎯', bg: '#FDA4AF' },
  { emoji: '👑', bg: '#FEF08A' },
  { emoji: '🚀', bg: '#BAE6FD' },
  { emoji: '🌟', bg: '#FDE68A' },
  { emoji: '🍄', bg: '#FECACA' },
  { emoji: '🌵', bg: '#A7F3D0' },
  { emoji: '🍀', bg: '#86EFAC' }
] as const;

export const NICKNAME_ADJECTIVES = [
  '欧皇', '锦鲤', '暴富', '自摸', '翻盘', '连胜', '躺赢', '发财',
  '快乐', '摸鱼', '干饭', '吃瓜', '微醺', '元气', '淡定', '稳健',
  '起飞', '冲锋', '神算', '闪现', '满血', '热血', '机智', '优雅',
  '开心', '迷糊', '霸气', '超能', '幸运', '招财', '无敌', '酷炫',
  '悠闲', '熬夜', '清一色', '天胡', '绝杀', '满贯', '必胜', '旺财',
  '好运', '顺风', '暴击', '佛系'
] as const;

export const NICKNAME_NOUNS = [
  '小狐狸', '大熊猫', '小狮子', '青蛙君', '章鱼哥', '独角兽', '小企鹅', '招财猫',
  '小柴犬', '垂耳兔', '布朗熊', '小考拉', '胖老虎', '佩奇猪', '小奶牛', '齐天猴',
  '小黄鸭', '猫头鹰', '哈士奇', '小仓鼠', '干脆面', '小水獭', '小刺猬', '小乌龟',
  '大鲸鱼', '小海豚', '霸王龙', '火烈鸟', '小树懒', '小蜜蜂', '小蝴蝶', '小鲨鱼',
  '小草莓', '水蜜桃', '牛油果', '大西瓜', '甜甜圈', '奶茶控', '雀圣', '牌神',
  '大赢家', '气氛组', '财神爷', '台球手', '桌游王', '好运星'
] as const;

export const STANDALONE_NICKNAMES = [
  '今天手气爆棚', '牌桌常胜将军', '全村的希望', '气氛组组长',
  '只赢不输侠', '快乐摸鱼人', '天选打牌人', '满血复活王',
  '锦鲤附体中', '低调大赢家', '夜宵买单王', '全场最佳MVP',
  '绝地翻盘手', '顺风顺水君', '一发入魂王', '发财小能手',
  '杠上开花王', '牌运亨通星', '聚会开心果', '好运连连看',
  '佛系躺赢家', '快乐干饭人', '幸运星本人', '稳操胜券君'
] as const;

export function makeAvatarDataUri(emoji: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="42">${emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function randomInt(max: number): number {
  return Math.floor(Math.random() * max);
}

export function randomPresetAvatarUri(excludeUri?: string): string {
  const total = PRESET_AVATARS.length;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const item = PRESET_AVATARS[randomInt(total)];
    const uri = makeAvatarDataUri(item.emoji, item.bg);
    if (!excludeUri || uri !== excludeUri) {
      return uri;
    }
  }
  const fallback = PRESET_AVATARS[randomInt(total)];
  return makeAvatarDataUri(fallback.emoji, fallback.bg);
}

export function randomPresetNickname(excludeName?: string): string {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    // 85% 走 形容词+角色词（2000+ 组合），15% 走精选聚会趣味词
    let candidate: string;
    if (Math.random() < 0.85) {
      const adj = NICKNAME_ADJECTIVES[randomInt(NICKNAME_ADJECTIVES.length)];
      const noun = NICKNAME_NOUNS[randomInt(NICKNAME_NOUNS.length)];
      candidate = `${adj}${noun}`.slice(0, 8);
    } else {
      candidate = STANDALONE_NICKNAMES[randomInt(STANDALONE_NICKNAMES.length)];
    }
    if (!excludeName || candidate !== excludeName) {
      return candidate;
    }
  }
  return `${NICKNAME_ADJECTIVES[randomInt(NICKNAME_ADJECTIVES.length)]}${
    NICKNAME_NOUNS[randomInt(NICKNAME_NOUNS.length)]
  }`.slice(0, 8);
}

export function generateRandomWebProfile(exclude?: {
  nickname?: string;
  avatarUrl?: string;
}): { nickname: string; avatarUrl: string } {
  return {
    nickname: randomPresetNickname(exclude?.nickname),
    avatarUrl: randomPresetAvatarUri(exclude?.avatarUrl)
  };
}

export function nextPresetAvatarUri(currentUri?: string): string {
  return randomPresetAvatarUri(currentUri);
}

// Only send a preset identifier or an inline thumbnail. Device paths stay local.
const presetUris = PRESET_AVATARS.map(({ emoji, bg }) => makeAvatarDataUri(emoji, bg));
export function partyAvatar(uri: string) {
  const index = presetUris.indexOf(uri);
  if (index >= 0) return 'preset:' + index;
  return uri.length <= 24000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(uri) ? uri : '';
}

export function avatarSource(value?: string) {
  if (!value) return '';
  if (value.startsWith('preset:')) return presetUris[Number(value.slice(7))] || '';
  return partyAvatar(value) ? value : '';
}
