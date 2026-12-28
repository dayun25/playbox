/**
 * 聚玩工具箱 — 插件化工具注册表
 * 后续新增线下聚会工具只需新增分包并在此注册条目即可。
 */

export interface ToolManifest {
  id: string;
  name: string;
  tagline: string;
  description: string;
  emoji: string;
  art?: string;
  accentColor: string;
  badge?: string;
  entryPath: string;
  orientation: 'portrait' | 'landscape' | 'both';
  enabled: boolean;
}

export const IS_CHARADES_ONLY_RELEASE =
  import.meta.env?.VITE_RELEASE_MODE === 'charades-only';

export const TOOL_REGISTRY: ToolManifest[] = [
  {
    id: 'scoreboard',
    name: '全能计分板',
    art: '/static/score-penguin.svg',
    tagline: '本地记分，或联机同步',
    description: '2~12人自由加减或划账记分，自动算账，支持房间码实时同步。',
    emoji: '🧮',
    accentColor: '#FFD644',
    badge: '2～12 人',
    entryPath: '/packages/scoreboard/pages/lobby/index',
    orientation: 'both',
    enabled: !IS_CHARADES_ONLY_RELEASE
  },
  {
    id: 'charades',
    name: '比划词卡',
    art: '/static/charades-rabbit.svg',
    tagline: '一个人猜，其他人比划',
    description: '闭嘴纯肢体表演，低头答对、抬头跳过，内置四大主题与自定义词包。',
    emoji: '🎭',
    accentColor: '#7CC4FF',
    badge: '横屏猜词',
    entryPath: '/packages/charades/pages/home/index',
    orientation: 'landscape',
    enabled: true
  },
  {
    id: 'undercover',
    name: '谁是卧底',
    art: '/static/undercover-cat.svg',
    tagline: '4～12 人，一人一部手机',
    description: '创建或加入联机房间，房主选题，大家各自看词、描述和投票。',
    emoji: '🕵️',
    accentColor: '#C7B4FF',
    badge: '多人联机',
    entryPath: '/packages/party/undercover',
    orientation: 'portrait',
    enabled: !IS_CHARADES_ONLY_RELEASE
  },
  {
    id: 'soup',
    name: '海龟汤',
    art: '/static/soup-turtle.svg',
    tagline: '一人主持，大家推理',
    description: '4 个主题共 400 题，按标题选题或随机抽取，一起还原故事真相。',
    emoji: '🐢',
    accentColor: '#8AE5C1',
    badge: '离线可玩',
    entryPath: '/packages/party/soup',
    orientation: 'portrait',
    enabled: false
  }
];
