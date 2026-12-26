# playbox 云函数部署

## 从现有 06、07 或 08 升级

1. 备份数据库和线上函数，确认目标项目为 `box`。选择没有进行中对局的时段，避免旧云函数与新字段同时使用。
2. 在 SQL Editor 一次执行 [09_room_sync.sql](09_room_sync.sql) 全文。09 包含 06～08 的字段和读取函数，可重复执行。无需再跑旧脚本，旧版读取函数会覆盖本版。原有单卧底局保留原座位。
3. 在现有 `playbox` 函数编辑器内替换为 [单文件 index.ts](../../dist/playbox-edge/index.ts) 全文并部署。按下文保持现有网关设置。SQL 和函数都就绪后再发布配套网页。前端和函数分开部署。
4. 发布后用两个独立浏览器入房，核对改名、加入和退出。四人发牌后，名单旁应显示“实时同步”。若显示“定时同步”，检查 Realtime 的公共 Broadcast 可用性、网络和数据库函数 `realtime.send(jsonb,text,text,boolean)`，无需开放游戏表权限。

**同步机制**。卧底的数据库触发器只向随机频道发送空的变更提示。网页凭座位票据向数据库核对，同轮仅取已投座位列表。头像在当前房间内存中复用，改名、换人、强制刷新或重连时重新读取。实时连接正常时，对局中每 5 秒校验一次，等待室和结算后每 30 秒校验一次。收到通知或点击“刷新”时提前核对，断线后回退轮询。计分板继续按流水游标同步，名单不变时使用已缓存的玩家资料。

默认按发牌时的实际人数分配卧底，4～5 人配 1 名，6～8 人配 2 名，9～12 人配 3 名。房主可手动选更少的卧底。旧客户端未传人数时按 1 名处理。所有卧底使用相同词，白板模式下均无词。仅公开总人数和已出局角色，存活玩家身份在终局揭晓。最后一名卧底出局则平民胜，剩余卧底人数达到平民人数则卧底胜。

**投票记录**。旧局已经清除的选票无法补录。

发牌时由房主选择公开投票去向，默认关闭。关闭时历史只存每轮结论和汇总，开启时全员投完才写入对应关系。回到等待室会清空本局历史并关闭公开。验收覆盖平票、连续淘汰、断线重入和下一局恢复匿名。

**联机名片和选题**。已部署过 Edge 版 01 或 01B 的项目也可以直接执行 09。无需执行 03、04。房内改名仅更新本人当前座位，历史得票保留结算时的昵称。

验收时用四个客户端建房、加入，确认大家头像一致。房主选择主题和题号后发牌，分别验证经典局只显示本人的词、知情局额外显示本人身份、白板局仅卧底的词为空。刷新后应恢复原座位和模式。若回退，先回退前端和云函数，保留兼容的头像和模式字段。

适用 Supabase 托管项目。计分、卧底共用一个名为 `playbox` 的 Edge Function。**已运行旧版 01 的用户只需备份后执行 [01B](01B_edge_bridge.sql) 和 [新版 02](02_verify.sql)，无需重跑 01。** 其他旧库按 [升级指南](README.md) 完成 00、01、02。新项目先安装完整 SQL。不要在此阶段执行 03。

## 方式一 · 控制台

1. 在 Supabase 项目中进入 [Edge Functions 编辑器](https://supabase.com/docs/guides/functions/quickstart-dashboard)，选择 Deploy a new function → Via Editor，名称填 `playbox`。
2. 将交付包里的 `index.ts` 全文粘到编辑器的同名文件并部署。它是单文件构建产物，可从仓库根目录使用 `node scripts/build-playbox.mjs` 重新生成，位于 `dist/playbox-edge/index.ts`。不要只复制仓库多文件源码的入口。
3. 仅对 playbox 关闭网关的旧 JWT 验证（Verify JWT），以支持免登录玩家和新的 publishable key。函数会核对项目公开密钥、房间凭证和操作权限。公开密钥本身不是用户身份，也不能阻止第三方消耗调用额度。其他函数保持原来的设置。

## 方式二 · 命令行

在包含 supabase/config.toml 和 supabase/functions/playbox 的仓库根目录执行。项目标识是控制台显示的 Project Ref，命令中的占位符需要替换。

```sh
npx supabase login
npx supabase functions deploy playbox --project-ref YOUR_PROJECT_REF --use-api
```

配置文件只为 playbox 设置 verify_jwt=false。托管函数使用平台提供的 SUPABASE_DB_URL、SUPABASE_ANON_KEY 和 SUPABASE_PUBLISHABLE_KEYS。无需把数据库密码或管理员密钥写进前端。如需使用专门的连接池地址，可在 Edge Function Secrets 设置 PLAYBOX_DB_URL，使用有权限访问项目游戏表的连接。此实现关闭预编译缓存，每个函数实例最多开一个数据库连接。凭证仅保存在服务端。详见 [官方环境变量](https://supabase.com/docs/guides/functions/secrets)。

## 验收与切换

- 在控制台调用测试中使用 POST，添加 apikey 请求头，值为该项目的 publishable key 或旧版 anon key。Content-Type 使用 application/json。请求体为 `{"service":"score","req":{"action":"ping"}}`。收到 `{"ok":true}` 说明函数已连通数据库。401 时检查 key 与网关开关，503 时检查函数日志、项目连接和 01。
- 部署新版前端后，用两台手机测试计分和刷新，四台测试卧底发牌与投票。微信小程序 request 合法域名需包含项目 HTTPS 域名，socket 需包含对应 WSS 域名。
- 通过后再按 README 执行 03、04。旧 APK 在此之后无法联机，升级前先补传旧账本。回滚时先停止新版写入，切回旧客户端和对应 SQL，停用新版函数。不要把数据库回滚脚本当作云函数的日常发布方式。

## 观察免费用量

[官方免费方案](https://supabase.com/pricing)包含每月 50 万次 Edge Functions 调用、5 GB 出站流量、每项目 500 MB 数据库。组织内其他项目也会消耗共享额度。[失败调用也计数，OPTIONS 预检不计数](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations)。

- 每次建房、加入、提交投票、计分写入或修改设置发起一次函数请求。计分离线补传每批最多 50 条。高频读走带凭证的 playbox_read，不消耗函数调用次数，仍消耗数据库资源与出站流量。状态未变时只返回 unchanged。海龟汤和比划词卡离线玩法不调用函数。
- 8 人完整一局卧底，建房和加入共 8 次，开始 1 次，两轮投票 8+7 次，重置 1 次，共 25 次。8 人同房再玩一局可省 8 次。平票重投、刷新失败重试、额外操作及其他应用调用需要另计。
- 05_monitor.sql 的 edge_actions_30d 和 direct_reads_30d 仅表示过去 30 天写入统计表的操作。网关拒绝、函数异常、ping、无效请求可能不在统计内。实际配额以 Supabase 的 Usage 为准，建议同时核对 Edge Function Invocations、Egress 和 Database Size。
- 只兼容 PostgREST 的第三方平台无法仅靠 SQL 运行此版本。使用 MemFire 等平台之前须确认支持同路径的 Deno 函数、npm:postgres、服务端环境变量及数据库连接，免费配额按该平台实际套餐计算。
