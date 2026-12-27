# 本地并发与故障回放

只使用隔离的本机 PostgreSQL，测试不连接 Supabase。需要 Node 24、Chrome、PostgreSQL 17、postgres.js 3.4.7 和 playwright-core 1.66.1。可以在独立测试目录安装后两项，避免改变应用依赖。

本地实例仅监听 127.0.0.1。测试账号为 `playbox_test`，需能创建测试库及安装函数，实例需预先创建无登录权限的角色 `anon`、`authenticated`。用临时数据库管理员账号初始化专用实例，勿使用生产账号。脚本每次创建随机命名的新库，结束时仅删除本次新建的数据库。

~~~powershell
npm run typecheck
npm test
npm run test:db
node scripts/build-playbox.mjs

# 设置 PGPORT 和 PGPASSWORD，默认端口 55487。以下命令在独立终端执行。
$tools = Join-Path $env:TEMP 'playbox-qa'
npm install --prefix $tools --no-audit --no-fund postgres@3.4.7 playwright-core@1.66.1
$env:PLAYBOX_PG_DRIVER = "$tools/node_modules/postgres/src/index.js"
$env:PLAYBOX_BROWSER_DRIVER = "$tools/node_modules/playwright-core/index.mjs"
$env:PLAYBOX_H5_DIR = "$tools/h5"
$env:UNI_OUTPUT_DIR = $env:PLAYBOX_H5_DIR
$env:VITE_CLOUD_PROVIDER = 'memfire'
$env:VITE_SUPABASE_URL = 'https://local.invalid'
$env:VITE_SUPABASE_ANON_KEY = 'sb_publishable_test'
npm run build:h5
npm run test:concurrency -- --browser
~~~

不传 `--browser` 时只跑数据库并发部分。测试网页只接受本地构建文件和模拟域名，接口执行真实处理函数，实时通道用 PostgreSQL 通知模拟。不要把这个测试构建用于发布。

## 核对标准

- 先按默认房间限额写入 120 笔，再提交 40 笔并模拟限流窗口恢复。重放后应为 160 笔。随后只在本次临时库提高写入与加入预算，测试高并发。
- 4 个卧底房同时满员，每房 12 个座位、6 轮平票。每张票并发重复提交，所有客户端每轮只能前进一次。旧轮请求不得污染下一轮。心跳与移出、最后一票与移出竞争时，以事务提交结果为准。
- 4 个计分房各 12 个客户端，校验分页漏读、重复回包、撤销、同号冲突回滚和归档竞争。每房最终有 242 条独立流水，合计 968 条。峰值由实际数据库事务计数，连接池上限 32。
- 浏览器测试包含 6 个卧底会话和 2 个计分会话。覆盖请求未到达、写入后回执丢失、漏通知、重复通知、断网期间记分、重开、双向给分、归档与恢复、结算分享、撤销和双方重载。核对数据库记录数及两边分数。

这些测试不能替代不同运营商真机、系统强杀和实际云平台的长时间验证。可用 [05_monitor.sql](05_monitor.sql) 只读核对请求和限流趋势，实际账单以云平台为准。
