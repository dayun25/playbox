// 头像下标会作为 preset:编号 存入房间。只在末尾追加，并同步云函数的编号上限。
const colors = ['#BAE6FD', '#FDE68A', '#C4B5FD', '#A7F3D0', '#FED7AA', '#FBCFE8', '#C7D2FE', '#BEF264'];
const extraAvatars = [
  // 动物、飞鸟和水族，每个头像使用一个 Unicode 码点
  '🐭🐗🐴🐲🐍🐑🐓🐘', '🐪🐿🦒🦓🦌🦏🦛🦍', '🦘🦙🦡🦨🦧🦇🐾🐌',
  '🦅🦆🦢🦜🦚🕊🐦🐣', '🐟🐠🐡🦞🦐🦀🦑🐚', '🐊🦎🦕🐞🐛🐜🐋🦗',
  // 水果、点心和小吃
  '🍏🍎🍐🍊🍋🍌🍇🍍', '🍈🍒🥝🥥🍅🍆🥕🌽', '🍙🍣🍤🍜🍥🥟🍞🥐',
  '🍟🌭🌮🥪🥞🍳🍿🧀', '🍦🍧🍨🍰🍫🍬🍭🍮',
  // 花草、星空和自然
  '🌻🌷🌹🌸🌼🌺💐🍁', '🌈🌙🌞🌎🔥💧🌊⚡', '🌴🌲🌱🍂🍃🌾🐉🌋',
  // 运动、乐器和旅行
  '⚽🏀🎾🏈🎱🏓🏸🎳', '🎸🎷🎺🎻🎧🎤🎹🥁', '🚗🚲🚌🚂🚁🚢⛵🎡', '🎨💎🎩🎈🧸🤖👻👽',
].flatMap((group, row) => Array.from(group, (emoji, i) => ({ emoji, bg: colors[(row + i) % colors.length] })));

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
  { emoji: '🍀', bg: '#86EFAC' },
  ...extraAvatars
] as const;

export const NICKNAME_ADJECTIVES = [
  '欧皇', '锦鲤', '暴富', '自摸', '翻盘', '连胜', '躺赢', '发财',
  '快乐', '摸鱼', '干饭', '吃瓜', '微醺', '元气', '淡定', '稳健',
  '起飞', '冲锋', '神算', '闪现', '满血', '热血', '机智', '优雅',
  '开心', '迷糊', '霸气', '超能', '幸运', '招财', '无敌', '酷炫',
  '悠闲', '熬夜', '清一色', '天胡', '绝杀', '满贯', '必胜', '旺财',
  '好运', '顺风', '暴击', '佛系', '自信', '潇洒', '乐天', '逍遥',
  '蹦跶', '蹦迪', '打盹', '贪吃', '慢跑', '偷懒', '迷路', '夜游',
  '爆笑', '机灵', '搞怪', '害羞', '乖巧', '高冷', '呆萌', '傲娇',
  '冒泡', '潜水', '冲浪', '追风', '逐浪', '踏雪', '追星', '飞天',
  '银河', '月光', '星际', '云端', '海岛', '极光', '深海', '雨林',
  '薄荷', '蜜糖', '海盐', '芝士', '焦糖', '香草', '柠檬', '抹茶',
  '摇滚', '爵士', '复古', '闪亮', '发光', '彩虹', '霓虹', '霹雳',
  '全能', '神秘', '勇敢', '大力', '闪电', '疾风', '满分', '天才'
] as const;

export const NICKNAME_NOUNS = [
  '小狐狸', '大熊猫', '小狮子', '青蛙君', '章鱼哥', '独角兽', '小企鹅', '招财猫',
  '小柴犬', '垂耳兔', '布朗熊', '小考拉', '胖老虎', '佩奇猪', '小奶牛', '齐天猴',
  '小黄鸭', '猫头鹰', '哈士奇', '小仓鼠', '干脆面', '小水獭', '小刺猬', '小乌龟',
  '大鲸鱼', '小海豚', '霸王龙', '火烈鸟', '小树懒', '小蜜蜂', '小蝴蝶', '小鲨鱼',
  '小草莓', '水蜜桃', '牛油果', '大西瓜', '甜甜圈', '奶茶控', '雀圣', '牌神',
  '大赢家', '气氛组', '财神爷', '台球手', '桌游王', '好运星', '小侦探', '预言家',
  '小浣熊', '长颈鹿', '斑马君', '小河马', '小松鼠', '梅花鹿', '小袋鼠', '羊驼',
  '小海豹', '小龙虾', '寄居蟹', '海星', '小丑鱼', '海马', '大白鹅', '小海鸥',
  '小野猪', '小象', '小蜗牛', '小毛球', '小恐龙', '飞鱼', '小猎豹', '小鹦鹉',
  '小笼包', '汤圆', '饭团', '小饼干', '蛋挞', '布丁', '泡芙', '松饼',
  '可颂', '爆米花', '小丸子', '小麻薯', '甜筒', '棉花糖', '小馒头', '果冻',
  '小番茄', '小橘子', '小芒果', '小樱桃', '小栗子', '小南瓜', '椰子', '小土豆',
  '吉他手', '鼓手', '魔术师', '旅行家', '冒险家', '宇航员', '发明家', '飞行员',
  '小船长', '向导', '守门员', '弓箭手', '骑士', '小巫师', '大厨', '指挥官',
  '小火箭', '纸飞机', '小风车', '小星球', '小行星', '向日葵', '蒲公英', '小蘑菇'
] as const;

export const STANDALONE_NICKNAMES = [
  '今天手气爆棚', '牌桌常胜将军', '全村的希望', '气氛组组长',
  '只赢不输侠', '快乐摸鱼人', '天选打牌人', '满血复活王',
  '锦鲤附体中', '低调大赢家', '夜宵买单王', '全场最佳MVP',
  '绝地翻盘手', '顺风顺水君', '一发入魂王', '发财小能手',
  '杠上开花王', '牌运亨通星', '聚会开心果', '好运连连看',
  '佛系躺赢家', '快乐干饭人', '幸运星本人', '稳操胜券君',
  '再来一局嘛', '让我想想看', '我先笑为敬', '坐等神反转',
  '开局先喝水', '全靠第六感', '别看我看他', '听起来有理',
  '自带掌声', '本桌喜剧人', '表情管理中', '脑洞营业中',
  '先吃一口瓜', '今天不熬夜', '打个盹就来', '正在憋大招',
  '会飞的土豆', '月亮邮递员', '星球巡逻员', '快乐收藏家',
  '奶茶续命中', '布丁保卫者', '橘子汽水侠', '夜宵研究员'
] as const;

export function makeAvatarDataUri(emoji: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="42">${emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function randomInt(max: number): number {
  return Math.floor(Math.random() * max);
}

const presetUris = PRESET_AVATARS.map(({ emoji, bg }) => makeAvatarDataUri(emoji, bg));

function pickOther(total: number, valueAt: (index: number) => string, previous?: string) {
  const index = randomInt(total);
  const value = valueAt(index);
  if (value !== previous) return value;
  // 撞到当前选项时，从其余位置等概率重抽一次。
  const other = randomInt(total - 1);
  return valueAt(other < index ? other : other + 1);
}

export function randomPresetAvatarUri(excludeUri?: string): string {
  return pickOther(presetUris.length, i => presetUris[i], excludeUri);
}

export function randomPresetNickname(excludeName?: string): string {
  // 组合名和独立昵称等概率抽取，避免少量独立昵称被频繁抽中。
  const nouns = NICKNAME_NOUNS.length;
  const combinations = NICKNAME_ADJECTIVES.length * nouns;
  return pickOther(combinations + STANDALONE_NICKNAMES.length, i => {
    if (i >= combinations) return STANDALONE_NICKNAMES[i - combinations];
    return NICKNAME_ADJECTIVES[Math.floor(i / nouns)] + NICKNAME_NOUNS[i % nouns];
  }, excludeName);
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
