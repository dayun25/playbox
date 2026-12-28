# playbox 项目交接 · 大云的百宝箱

更新于 2026-12-15，以下时间均为北京时间。**网页版、Supabase 云函数和数据库 06 已上线。Android 和微信小程序本次未发版。** 当前正式库无需重跑升级脚本。

## 本次发布与验收

| 交付物 | 版本与证据 |
|---|---|
| 源码 | [main · 9e05e51](https://github.com/dayun25/playbox/commit/9e05e51a1ec8d09e94c2eeeec38043133ac6a6e1) 于 01:26 提交。[构建与同步](https://github.com/dayun25/playbox/actions/runs/49347686114) 成功。上一版源码为 [427d426](https://github.com/dayun25/playbox/commit/427d42674e4e6b9a151010df250d2f4f3861b143)。 |
| 网页 | [box · gh-pages · 7f07cb2](https://github.com/dayun25/box/commit/7f07cb2c9e5c0cc65307e43dab0cc637db6b911c) 于 01:27 [部署成功](https://github.com/dayun25/box/actions/runs/49347792076)。常规入口和带版本参数的入口均加载 `assets/index-BpcW-9jn.js`，下载页可访问。文件名仅用于识别本次构建。 |
| 数据库和云函数 | 项目负责人已在 `box` 执行 [06_party_profile.sql](v2.1/06_party_profile.sql) 并部署 `playbox`。06 增加房间模式 `game_mode`、座位头像 `avatar`，更新 `snapshot` 读取函数。旧接口权限和维护开关不在 06 的变更范围内。 |

- **生产联机验收通过。** 使用四个模拟客户端在同一个临时房建房、加入，核对昵称头像、凭证读取与未变更响应。四个主题的第 100 题均已验证，覆盖经典、知情和白板模式。白板局完成投票、揭晓与重置，测试房已解散。四台真机联测和本次发布后的计分板双机回归仍待完成。
- **隐私修复已生效。** 正式网页配置的悉尼 `ping` 返回 HTTP 200、`ok=true` 和 `X-Playbox-Id`，不再返回 `Server-Timing`。正式包诊断入口与缓存检查通过。新版部署后尚未在管理员日志里复核 `playbox_perf`。
- **题库已核对。** 正式网页中的 400 道海龟汤已逐题比对标题、汤面、提示、汤底。卧底词库在云函数端，客户端只需主题和题号。完整离线答案文件 `release-artifacts/聚会题库-等字数词对与分级海龟汤.html` 仅留本机，未作为网页发布。

## 下次接手先处理

| 优先级 | 已知状态 | 下一步与完成标准 |
|---|---|---|
| 1 · 备份与检查 | 已保存上线前云函数。未确认有可恢复的生产数据库备份，也未在 06 后重查权限。 | 在控制台运行只读 [02](v2.1/02_verify.sql) 和 [05](v2.1/05_monitor.sql)，核对下方基线。确认数据库备份可恢复，再安排后续数据库变更。 |
| 2 · 旧客户端 | GitHub 最新 [Android Release](https://github.com/dayun25/playbox/releases/tag/v2.0.0) 仍为 v2.0.0，使用 Debug 证书。小程序本地构建已通过，线上版本未确认。 | 核对在用客户端、旧账本备份与补传，确认 Android 正式签名和包名，完成小程序真机联机验证。 |
| 3 · 数据库权限 | 发布前 `locked=false`、`maintenance=false`，旧接口仍开放，旧表读写权限较宽。本次没有执行 03、04。 | 旧客户端仍在使用时，**不要执行 03 或 04**。等兼容期结束后再按下文分步切换。 |

## 仓库和访问入口

- 本机工作目录为 `D:\workspace\Codebases\playbox`。旧目录 `charades-miniprogram` 已迁空。迁移时保留的 Git 元数据副本在新目录的 `.git\migration-backup-427d426`，无需用于日常开发。
- 改代码在 [dayun25/playbox](https://github.com/dayun25/playbox) 的 `main` 分支。静态产物由工作流发布到 [dayun25/box](https://github.com/dayun25/box) 的 `gh-pages` 分支，手工修改发布仓库会被下次构建覆盖。
- 分享统一使用 [网页版 /box/](https://dayun25.github.io/box/) 和 [下载页 /box/download/](https://dayun25.github.io/box/download/)。`/playbox/` 是跳转页，旧的 `/charades-miniprogram/` 网页地址已失效。
- Supabase 项目为 `box`，Edge Function 名为 `playbox`。数据库、云函数、静态网页、APK 和小程序分别发布。**推送 main 不会同步更新云函数或执行 SQL**。

## 从哪里改代码

| 需求 | 入口与关键行为 |
|---|---|
| 首页、新增工具 | [工具注册表](../src/config/tools.ts)、[分包路由](../src/pages.json)、[大厅](../src/pages/hub/index.vue)。新增游戏同时登记入口和路由。 |
| 统一名片 | [名片编辑](../src/shared/components/ProfileSheet.vue)、[本机偏好](../src/shared/stores/app.ts)、[头像转换](../src/shared/utils/avatars.ts)。大厅、计分板和卧底共用本机昵称和头像，修改用于下次入座，旧席位和历史账本保留。 |
| 比划词卡、海龟汤 | [词卡](../src/packages/charades/)、[选题页](../src/packages/party/soup.vue)、[题目文件](../src/packages/party/stories/)、[筛选和进度恢复](../src/packages/party/stories.ts)。两款均可离线玩。题目 ID 对应已保存的顺序，扩充时不要重排旧 ID。 |
| 计分板 | [计分引擎](../src/packages/scoreboard/engine.ts) 按流水算分。[Store](../src/packages/scoreboard/store.ts) 管理本地账本、待补传队列和玩家绑定。[同步适配器](../src/packages/scoreboard/sync/memfire.ts) 通过通知和游标拉取增量。 |
| 谁是卧底 | [联机大厅与房间](../src/packages/party/undercover.vue)、[选题范围](../src/packages/party/topics.ts)、[云端词库](../supabase/functions/playbox/decks.ts)、[发牌与投票](../supabase/functions/playbox/undercover.ts)。4～12 人，六位房间码。可建房、加入或恢复保留的座位。修改词库后需单独部署云函数。 |
| 请求、权限和日志 | [前端请求](../src/shared/utils/rpc.ts)、[云函数入口](../supabase/functions/playbox/index.ts)、[校验与限流](../supabase/functions/playbox/handler.ts)、[计分写入](../supabase/functions/playbox/score.ts)、[分段计时](../supabase/functions/playbox/timing.ts)。 |

**题库约定。** 卧底各主题题量可不同，每组两词等字数，全库用词不重复。新增题目时在对应主题末尾追加，并同步更新 topics.ts 的 questionCounts。房主可随机抽题或按主题指定题号。海龟汤四个主题各 100 题，每个主题 40 道轻松、35 道进阶、25 道烧脑。60 道悬疑惊悚题计入烧脑题，可单选或排除。相关断言见 [题库测试](../tests/party.test.ts)。

建房、加入、投票、记分等写操作用 `/functions/v1/playbox?forceFunctionRegion=ap-southeast-2`。此前手机旧页面未携带区域参数，一次记分在美国西部执行，服务端耗时 4.15 秒。重新打开网页后，指定悉尼的建房约 202 毫秒、抽样记分约 28 毫秒。以上为历史服务端样本，手机总耗时还包括网络和渲染。遇到旧页面先重新打开正式网址，保留站点数据。

计分同步和卧底刷新走 `/rest/v1/rpc/playbox_read`，不消耗 Edge Function 调用次数，仍消耗数据库资源和流量。计分板的 Realtime 仅发送版本信号，断线后退回轮询。卧底采用自适应轮询。房间码用于邀请，设备凭证存本机。清除浏览器数据或卸载应用可能丢失本地账本和凭证。

## 本地启动与验证

本机验证环境为 Node.js 24.14.0、pnpm 10.34.10。GitHub Actions 使用 Node.js 22、pnpm 11。仓库只跟踪配置模板 [.env.example](../.env.example)。本地联调可在根目录创建已忽略的 `.env.local`，填写测试项目的 HTTPS 地址和公开密钥。

```dotenv
VITE_CLOUD_PROVIDER=memfire
VITE_SUPABASE_URL=https://<项目标识>.supabase.co
VITE_SUPABASE_ANON_KEY=<项目公开密钥>
```

这里的 `memfire` 是现有适配器名称。不要把数据库连接串、管理员密钥或签名私钥放入前端。网页曾保存的本地配置可能覆盖环境变量，调试时优先使用独立浏览器配置，不要清空用户存档。

```powershell
Set-Location -LiteralPath 'D:\workspace\Codebases\playbox'
git status --short --branch
git remote -v
npx --yes pnpm@10.34.10 install --frozen-lockfile
npm run typecheck
npm test
npm run test:db
npm run build:h5
node scripts/check-public-build.mjs h5
node scripts/build-playbox.mjs
npm run dev:h5
```

使用 pnpm 安装依赖，后续 npm 命令只运行仓库脚本。Windows 移动目录后应重新安装依赖，避免 pnpm 的目录链接仍指向旧位置。本次 46 项单测、类型检查、H5 和微信小程序构建、两个正式包的诊断检查、云函数单文件类型检查及本地数据库测试均通过。PGlite 测试覆盖旧 01 → 01B、06 重复执行、新库安装、1,010 条模拟历史流水、权限、三种模式、计票和回滚。

## 按交付物发布

**网页。** 查看 [Pages 工作流](../.github/workflows/deploy-pages.yml)。推送匹配路径的 `main` 变更后，依次核对 [源码仓库 Actions](https://github.com/dayun25/playbox/actions) 和 [站点仓库 Actions](https://github.com/dayun25/box/actions)，再用手机打开 `/box/`。仅更新文档或云函数源码通常不会触发网页发布。发布依赖 `BOX_DEPLOY_KEY`、`SUPABASE_URL` 和 `SUPABASE_ANON_KEY`。

**云函数。** 先保存当前线上版本。运行 `node scripts/build-playbox.mjs`，将生成的 `dist/playbox-edge/index.ts` 完整内容部署到已有的 `playbox`，不要单独粘贴多文件源码入口。具体步骤见 [云函数部署](v2.1/EDGE.md) 和 [性能验收](v2.1/PERFORMANCE.md)。在控制台用项目公开密钥发送以下 POST 请求，不会建房或记分。

```json
{"service":"score","req":{"action":"ping"}}
```

**微信小程序。** 运行 `npm run build:mp-weixin` 和 `node scripts/check-public-build.mjs mp-weixin`。微信开发者工具导入 `dist/build/mp-weixin`，核对 AppID、HTTPS 请求域名和 WSS 域名。完整包不用 `build:v1`，它只开放词卡入口。

**Android。** 检查 [签名配置和并存方案](v2.1/README.md#android-签名) 与 [发布工作流](../.github/workflows/release-app.yml)。交接核对时仓库未配置正式签名所需的 Secrets 和 Variables。新证书不能覆盖旧 Debug 签名安装包，独立包名也不会自动迁移账本。不要让用户直接卸载旧版。签名与备份方案验证后再使用未占用的新版本标签。此项目的原生 Android 壳打包 H5 产物，`build:app` 只构建资源。

## 现有数据库的切换与回退

**2026-12-15 执行 06 前的只读结果。** 初始基线是 4 个计分房间、35 条流水。发布前实查 11 个计分房间、51 条流水、11 个受保护房间，活跃卧底房间为 0。两项 `missing` 均为 0，`enabled=true`、`api=true`、`legacy_cleanup=false`，旧表读取与两个旧接口仍开放。以上数量会随业务变化。06 后已用正式接口验证新字段和读取行为，权限应以新一次只读查询为准。

**备份和回退。** 上线前云函数 ZIP 位于本机 `release-artifacts/backups/20261215-0119/playbox-before.zip`，内含 `index.ts`。该目录中的 `backup.txt` 是备份查询脚本，不能用于恢复数据库。若本次新版需要整体回退，先恢复兼容的网页，再恢复旧云函数，保留 06 新增字段。旧函数会重新返回 `Server-Timing`。不要把本地备份目录提交到仓库。

**现有库禁止使用[空库初始化脚本](memfire_setup.sql)。** 01、01B、06 已完成，无需重跑。脚本编号不代表要依次执行整个目录。

1. 如果 `api=false`、`legacy_cleanup=true` 或任一 missing 非零，先核对项目、备份及升级记录。不要继续收紧权限。
2. 确认所有仍需使用的客户端已升级、离线流水已补传、当前备份可恢复后，按 [升级说明](v2.1/README.md) 执行 [03](v2.1/03_lockdown.sql)。再次运行 02，确认 `locked=true`、`api=true`，旧表读取和两个旧写入接口均为 false。
3. 复测通过后再执行 [04](v2.1/04_maintenance.sql)，检查 `maintenance=true` 和维护任务。旧计分房间继续保护，启用后新建的计分房间按 7 天无活动规则清理，卧底房间有效期 6 小时。
4. [rollback.sql](v2.1/rollback.sql) 用于撤销对应版本的数据库升级，不适合单独回退 06。01B 路径会恢复旧 01 的兼容权限，无法找回已删除的数据。

## 上线验收与排查

- **两台设备测计分。** 建房、加入、各记一笔、撤销、断网记分再恢复，刷新后核对分数和流水没有重复。旧房间缺少管理权时按升级说明核验席位编号，不用公开设备 ID 认领。
- **四台设备测卧底。** 发牌时只能选择经典和白板。经典模式只显示自己的词，白板模式卧底翻牌后词语区域为空。局中名单不得暴露别人的词或身份。检查平票重投、正常出局、刷新续局与重开。正式环境只使用自建测试房，结束后解散。
- **慢在本机提交。** 查看云端 `playbox_perf` 的 `beginMs`、`sqlMs` 和 `finishMs`，核对实际响应区域。**慢在另一台设备更新**时优先检查 Realtime 订阅、WSS、轮询及前后台状态。
- **隐私检查。** 正式包长按首页不应弹诊断面板，不应写入 `playbox_timing_v1`。不在日志或交接记录中粘贴真实房间凭证、姓名、票选内容、密钥或连接串。
