# 第三方平台兼容性说明

2.1 云函数版以 Supabase 为目标。除兼容 PostgREST 外，平台还必须支持同路径部署的 Deno Edge Functions、npm:postgres 和数据库服务端连接。请先核对 [云函数部署要求](v2.1/EDGE.md)，不满足条件时下列历史配置不能单独提供完整联机服务。

> **零服务器费用 + 免自己买域名备案**：MemFire Cloud 是国内合规托管版 Supabase，自带已备案的 `*.memfiredb.com` 域名与免费版额度，支持原生 WebSocket 实时推送（一人记分，全桌秒刷新）。

---

## 第一步：注册并创建免费应用

1. 打开官网：[https://cloud.memfiredb.com/](https://cloud.memfiredb.com/)，使用微信或手机号注册登录。
2. 登录后点击 **「创建应用」**（或「新建项目」）：
   - **应用名称**：随便填，例如 `party-playbox`
   - **套餐/规格**：选择 **免费版（Free）**
   - **区域**：选离你最近的国内节点即可
3. 等待约 10~30 秒，应用状态变为「运行中」后点击进入应用控制台。

---

## 第二步  安装或升级数据库

已有项目按 [增量升级说明](v2.1/README.md) 分阶段切换，完成新版客户端验证再关闭旧表权限。空项目在 SQL 编辑器执行 [完整安装脚本](./memfire_setup.sql)。请保留 playbox_private 为私有 schema。

## 第三步：复制项目 URL 和 Anon Key

1. 在左侧菜单点击 **「应用设置」→「API」**（或总览页的连接信息）。
2. 复制下面两个值：
   - **URL**（项目 API 地址）：形如 `https://xxxxxxxxxxxx.memfiredb.com`
   - **anon public（公钥 Key）**：一长串以 `eyJ...` 开头的字符串（⚠️ 注意复制的是 `anon` 公钥，**千万不要**把 `service_role` 私钥放到前端！）

---

## 第四步：填入本小程序（二选一）

### 方式 A：直接写入项目环境变量（推荐，打包后所有用户开箱即用）
1. 在项目根目录复制 [.env.example](../.env.example) 并重命名为 **`.env.local`**（已在 `.gitignore` 中，不会泄露到 Git）。
2. 填入刚才复制的两个值：
   ```env
   VITE_MEMFIRE_URL=https://xxxxxxxxxxxx.memfiredb.com
   VITE_MEMFIRE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
   ```
3. 重新编译小程序：`pnpm build:mp-weixin`（或重启 `pnpm dev:mp-weixin`）。

### 方式 B：真机免重编快速测试
直接打开小程序首页（工具箱大厅），点击右上角 **「☁️ 云同步配置」**，粘贴 URL 和 Anon Key 点保存即可立即生效。

---

## 第五步：配置微信小程序合法域名（开发联调 + 正式上线必做）

1. **本地开发工具临时调试**：
   - 在微信开发者工具右上角「详情」→「本地设置」中，可先勾选 **「不校验合法域名…」** 立即测试建房与实时同步。
2. **真机体验版 & 正式上线必须配置**：
   - 登录 [微信公众平台](https://mp.weixin.qq.com/) → 左侧 **「开发管理」→「开发设置」→「服务器域名」** → 点击「修改」：
   - **request 合法域名**：填入 `https://xxxxxxxxxxxx.memfiredb.com`
   - **socket 合法域名**：填入 `wss://xxxxxxxxxxxx.memfiredb.com`
   - 保存即可（MemFire 官方域名已完成国内 ICP 备案，直接通过校验）。

---

## 第六步：验证是否接通

1. 进入小程序 →「全能计分板」→ 点击 **「☁️ 开联机房」**。
2. 进入计分板后，顶部状态小圆点变为 **🟢 `实时在线 · XXXXXX`** 即表示 WebSocket 实时推送已联通！
3. 用第二台手机扫码或点击转发的微信卡片进房，在一台手机上点 `+1` 或「💸 划账记一笔」，另一台手机会通过实时通知或增量轮询同步分数。
