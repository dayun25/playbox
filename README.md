# playbox · 大云的百宝箱

[打开网页版](https://dayun25.github.io/box/) · [下载 Android 版](https://dayun25.github.io/box/download/) · [项目交接文档](docs/HANDOVER.md)

源码仓库为 `dayun25/playbox`。网页由 `dayun25/box` 独立发布，分享链接统一使用 `/box/`。

朋友线下聚会工具集成平台，采用 **uni-app（Vue 3 + TypeScript + Pinia）+ 独立分包 + Local-First（本地优先）+ 多端编译（微信小程序 / App / H5）** 架构：

- **全能通用计分板**（兼容台球 / 麻将 / 扑克 / 桌游等任意场景）：
  - **2~12 人通用自适应布局**：2 人自动呈现大字号对决计分板（支持一键进入**横屏大屏翻牌模式**），3~12 人自动切换卡片网格。
  - **独立加减分 + 玩家间划账（零和记分）**：支持多选付分人（如 3 家给 1 家），结束一键生成**最少转账次数结账方案**。
  - **全量不可变流水 + 精准撤销 + 断电续局**：优先写本地存储，零网络也能秒记；支持微信卡片转发账单快照，也可一键开启 **MemFire Cloud 实时房间** 让全桌好友同步看分/共同记分。
- **比划词卡**（经典「你比划我猜」独立分包）：
  - 全程横屏掌机式分栏，举头顶体感翻转判定（低头答对、抬头跳过）+ 触屏备用操作。
  - 支持 15 秒 ~ 10 分钟自定义时长、4 大经典主题词库跨局不重复抽题、本地自定义词包批量导入与结算点击纠错。

---

## 聚会游戏

- **海龟汤**支持离线主持。日常反转、旅途见闻、舞台竞技、奇妙线索各 100 题。可搜索题名，按轻松、进阶、烧脑筛选，还能单独选取或排除 60 道悬疑惊悚题。进度保存在本机，主持人可私看汤底、给提示或向全桌公布答案。
- **谁是卧底**支持 4～12 部手机，与计分板共用本机名片。玩家凭六位房间码加入，房主从四个主题共 400 组等字数词对中选题或随机抽取。经典模式只发词，知情模式额外告知本人身份，白板模式下卧底没有词。全员投票后自动结算，最高票平局时重投。卧底出局则平民胜，存活到最后两人则卧底胜。

### 2.1 联机服务与旧库升级

**已有项目请先看 [增量升级说明](docs/v2.1/README.md)。** 已执行旧 01 的项目只补 [01B](docs/v2.1/01B_edge_bridge.sql)，跳过新版 01。备份、升级、02 核验、[部署云函数](docs/v2.1/EDGE.md)、部署和验证新版客户端后才执行 03、04。旧版直接读写计分表，提前关闭权限会中断旧版云计分。

- 全新项目使用 [完整安装 SQL](docs/memfire_setup.sql)，然后部署 playbox 云函数。
- 已使用旧版 Edge 云函数和读取接口的项目，更新本版前先备份并核对 [06 名片和模式升级](docs/v2.1/06_party_profile.sql)，再按 [部署说明](docs/v2.1/EDGE.md) 更新云函数和前端。
- 前端只配置 HTTPS 项目地址和公开密钥。计分板与卧底通过 Supabase Edge Functions 写入、凭证校验 RPC 查询，不要求注册。房间码仅发给同桌玩家。
- 仅本地开发构建提供[性能诊断面板](docs/v2.1/PERFORMANCE.md)。正式客户端不展示或保存操作耗时。管理员可在云函数日志中搜索 playbox_perf，或用[只读监控查询](docs/v2.1/05_monitor.sql) 查看用量与失败分布。
- Android 发布前按 [签名说明](docs/v2.1/README.md#android-签名) 配置正式证书。旧版与新包并存时不会自动迁移本地账本。

## 快速开发与在微信开发者工具中运行

### 1. 安装依赖与多端构建命令

```bash
pnpm install

# ① 微信小程序 · 首版纯比划词卡提审包（输出到 dist/build/mp-weixin）
pnpm build:v1

# ② 微信小程序 · 完整双工具版（比划词卡 + 全能计分板）
pnpm dev:mp-weixin
pnpm build:mp-weixin

# ③ App 端体验测试包资源（输出到 dist/build/app，可导入 HBuilderX 一键云打包 Android APK / iOS 测试包）
pnpm dev:app
pnpm build:app

# ④ H5 移动网页版（输出到 dist/build/h5，iOS Safari & 安卓浏览器打开即玩）
pnpm dev:h5
pnpm build:h5
```

### 2. 全自动发布 Android APK 与国内加速下载页（零 HBuilderX）
本项目内置原生 Android 壳工程（[android/](android/)）与双 GitHub Actions 工作流：
1. 在 GitHub 仓库 **Settings → Pages → Source** 选择 **GitHub Actions**（仅首次设置一次）。
2. 提交代码并打版本标签推送即可：
   ```bash
   git add .
   git commit -m "release: v2.0.0"
   git tag v2.0.0
   git push origin main --tags
   ```
3. GitHub Actions 将全自动完成：
   - [.github/workflows/release-app.yml](.github/workflows/release-app.yml)：跑通类型检查与全部单测 → 构建离线 H5 资源 → 用 Gradle 编译出已签名的 **`DayunPlaybox-Android.apk`** → 自动发布 GitHub Release；
   - [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml)：自动把最新 `.apk` 同源镜像到发布页并配置多条国内加速通道（`ghfast.top` / `gh-proxy.com` / 同源直链），同时部署在线 H5 体验版；
   - 发布后可访问[网页版](https://dayun25.github.io/box/)或[安装包下载页](https://dayun25.github.io/box/download/)。

### 3. 导入微信开发者工具
1. 打开微信开发者工具，选择「导入项目」。
2. 项目目录指向编译产物目录：
   - 开发调试：`dist/dev/mp-weixin`
   - 提审预览：`dist/build/mp-weixin`
3. AppID 已在 [src/manifest.json](src/manifest.json) 中配置（需要更换时直接修改 `mp-weixin.appid`）。

### 3. 本地自动化测试与类型校验

```bash
pnpm typecheck
pnpm test
```

---

## 开启 Supabase 联机服务

> 本地记分不依赖后端。第三方项目须另外确认支持兼容的 Deno 运行时和数据库连接。

1. 在 Supabase 创建项目。
2. **仅空项目**执行 [初始化脚本](docs/memfire_setup.sql)，并按 [云函数部署指南](docs/v2.1/EDGE.md) 部署 playbox。
3. 获取项目的 **URL**（如 `https://xxxxx.memfiredb.com`）和 **anon public key**，任选一种方式填入：
   - **构建注入**：复制 `.env.example` 为 `.env.local` 并填写 `VITE_MEMFIRE_URL` 与 `VITE_MEMFIRE_ANON_KEY`，重新编译；
   - **真机免重编测试**：直接点击工具箱首页右上角「☁️ 云同步配置」粘贴保存即可。
4. **小程序上线前**：在微信公众平台 → 开发管理 → 开发设置 → 服务器域名中，将该域名同时添加到：
   - `request 合法域名`：`https://你的项目域名`
   - `socket 合法域名`：`wss://你的项目域名`

---

## 目录结构

```text
├── src/
│   ├── manifest.json                 # 小程序配置（AppID、分包优化、按需注入）
│   ├── pages.json                    # 主包（竖屏大厅）+ 工具分包路由与按页横竖屏配置
│   ├── config/tools.ts               # 插件化工具注册表（后续新增工具只需在此注册）
│   ├── pages/hub/                    # 主包：聚玩工具箱大厅（竖屏）
│   ├── shared/                       # 公共底座：桌游风样式变量、本地存储、音效震动、全局 Store
│   ├── static/audio/                 # 5 个无版权轻量 WAV 短音效
│   └── packages/
│       ├── charades/                 # 独立分包 1：比划词卡（页面、词库、体感状态机）
│       └── scoreboard/               # 独立分包 2：全能计分板（流水引擎、Pinia Store、MemFire 同步层、页面）
├── docs/memfire_setup.sql            # MemFire Cloud 一键建表与 Realtime 开启脚本
└── tests/                            # Vitest 核心单元测试（charades + scoreboard）
```
