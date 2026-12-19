# DSH-AT

[English](README.md) | 简体中文

DSH-AT 是 DeepSeek Harness 的独立 H5 客户端与多机 Hub，灵感来自 AI-HUB 移动端插件。

仓库：<https://github.com/RelyYao/DSH-AT> · 插件 id：`dsh-at` · 本地状态：`~/.dsh/dsh-at/state.json`

1. **H5 访问** — 手机浏览器可以读取会话、发送消息、排队消息并停止当前轮次。
2. **多机访问** — 通过 Hub，一个 H5 地址即可访问多台 DeepSeek Harness 电脑；每台电脑仍保留自己的局域网直连地址。
3. **外网访问** — 让电脑连接公网 Hub，或设置公网 H5 地址，然后从电脑上扫码打开已配对的 H5。
4. **保留 DSH 远程访问** — 不改动 DSH 自带的远程连接。当它可从其他设备访问时，设置页可以生成一次性登录二维码，打开完整的 DSH 网页界面。
5. **账户区域入口** — 插件在账户启动器旁增加图标；点击会打开带当前二维码的 H5 设置页。
6. **不会无路可回** — 设置页有「返回 DSH」，从 DSH 打开的 H5 也保留「DSH」返回链接；即使入口被强制在当前窗口打开，也能返回。
7. **中英文界面** — H5 和设置页会跟随浏览器语言，并在顶栏提供「中文 / EN」切换；插件元数据也已本地化。
8. **DSH Web 风格工作区** — H5 使用左侧工作区/会话侧边栏、会话搜索、机器切换、对话区和底部输入框；会话可从侧边栏重命名和分叉。
9. **插件同步** — 电脑可以把已安装组合包/插件清单和非敏感 profile 配置上传到 Hub。选择不同机器后合并去重、预览结果，并在本机设置页应用。上传前会移除类似凭据的配置字段。

本插件由 DeepSeek Harness 插件和一个独立的轻量 Hub 服务端组成，不是原生 App。

## 架构

```text
手机 / 桌面浏览器
        │
        ├── 局域网直连 ──────────────► http://host:43110/（H5 + 配对 API）
        │
        └── Hub（HTTPS）────────────► Hub H5 + /api/aihub/hub/*
                                             ▲
                                             │ 主动向外的 WebSocket
                    ┌────────────────────────┴───────────────────────┐
                    │                                                │
              DSH 主机 A                                     DSH 主机 B
       插件：HTTP H5 + WS 客户端                      插件：HTTP H5 + WS 客户端
       gateway → ctx.typertGateway                    gateway → ctx.typertGateway
       session/list、events、prompt、cancel           session/list、events、prompt、cancel
```

每台主机：

- 启动一个独立 HTTP 服务，默认绑定 `0.0.0.0:43110`；
- 提供 H5 页面和静态资源；
- 在 `/api/aihub/v1/*` 下提供需要配对的 API；
- 以所属浏览器的身份调用宿主生成的 `ctx.typertGateway`；
- 可选地保持一条通往 Hub 的出站 WebSocket。

Hub：

- 以 `mode: hub` 提供同一套 H5 页面；
- 在 `/api/aihub/hub/machines` 列出已连接主机；
- 通过主机的 WebSocket 转发 `/api/aihub/host/:instanceId/api/aihub/v1/*`；
- 在数据目录中保存用户主动上传的插件同步快照（组合包清单、可寻址插件行、非敏感 profile 配置）；
- 不保存会话内容、主机令牌或插件私有存储。

H5：

- 每台机器在浏览器里保存一份主机令牌；
- 可以保存多台直连主机，或 Hub 上的所有主机；
- 轮询主机会话 API；当前轮次运行时发送的消息会排队；
- 提供 DSH Web 风格的侧边栏（工作区分组、会话搜索、重命名、分叉）、对话区和输入框；
- 可以通过 DSH 自带的远程连接登录，跳转到完整的 DSH 网页界面。

设置页：

- 为每个可用 H5 地址生成二维码，二维码中嵌入一次性配对码；
- 同时显示公网地址、公网 Hub、局域网和本机地址的二维码；
- 当 DSH 公告的地址可从其他设备访问时，可生成一次性的 DSH 远程连接登录二维码。
- 使用已配置的 Hub 上传、合并插件快照，并把预览后的合并结果应用到本机。

## 安装

在 DeepSeek Harness profile 中：

1. 打开 **设置 → 插件**，把这个目录作为本地 bundle 安装；或者用 `plugin_manager` 的 `install_bundle` 指向该目录。
2. 插件会启动本机 H5 服务，日志会打印实际端口，例如 `http://127.0.0.1:43110/`。
3. 在电脑上点击账户启动器旁的 DSH-AT 图标，或打开 `http://127.0.0.1:43110/admin`（实际端口以插件日志和页面显示为准）。
4. 用手机相机扫描二维码，H5 会自动配对并打开；也可以手动输入六位配对码。

设置页有 **返回 DSH** 按钮。如果页面是从 DSH 打开的，它会回到来源页面；否则回退到 DSH Web 公告的地址。

如果 43110 被占用，插件会尝试下一个可用端口，并写入状态文件。管理页会显示实际端口。

默认绑定地址为 `0.0.0.0`。只绑定本机回环地址：

```sh
DSH_AT_BIND=127.0.0.1
```

指定首选端口：

```sh
DSH_AT_PORT=43110
```

## Hub 服务端

`dsh-at-hub` 可执行文件包含在本包中，需要 Node.js 20+。

```sh
cd /path/to/DSH-AT
npm install
DSH_AT_HUB_SECRET='replace-with-a-long-random-secret' \
  node bin/dsh-at-hub.js --port 43100 --data-dir /var/lib/dsh-at
```

然后在每台电脑上：

- 打开本机管理页；
- 在 **多机 Hub** 中填写：
  - **Hub 地址**：`http://hub-host:43100` 或 `https://hub.example.com`；
  - **Hub 注册密钥**：与 `DSH_AT_HUB_SECRET` 相同；
- 保存。管理页应显示 **已连接**。

打开 Hub 地址上的 H5，它会列出所有已连接的电脑。每台电脑用自己的六位配对码单独配对。

### 环境变量

| 变量 | 使用方 | 含义 |
|---|---|---|
| `DSH_AT_HUB_SECRET` | Hub + 主机 | 必需的共享注册密钥。 |
| `DSH_AT_HUB_PORT` | Hub | 监听端口，默认 `43100`。 |
| `DSH_AT_HUB_HOST` | Hub | 绑定地址，默认 `0.0.0.0`。 |
| `DSH_AT_HUB_DATA_DIR` | Hub | 插件同步快照目录，默认包旁的 `./data`；服务环境建议使用持久路径，例如 `/var/lib/dsh-at`。 |
| `DSH_AT_HUB_URL` | 主机 | 管理页没有保存 Hub 地址时的回退地址。 |
| `DSH_AT_BIND` | 主机 | H5 绑定地址，默认 `0.0.0.0`。 |
| `DSH_AT_PORT` | 主机 | 首选 H5 端口，默认 `43110`。 |

旧变量 `AIHUB_HUB_SECRET`、`AIHUB_HUB_PORT`、`AIHUB_HUB_HOST`、`AIHUB_HUB_URL`、`AIHUB_H5_BIND`、`AIHUB_H5_PORT` 仍作为回退项接受，因此升级时不必重写现有环境文件。

公网 Hub 应在 Hub 端口前终止 TLS（Caddy、Nginx 等），Hub 地址使用 `https://`。主机自动把 WebSocket 升级为 `wss://`。

完整的 Linux 固定域名、systemd 和 Caddy 部署步骤见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

### 最小 systemd 示例

```ini
[Unit]
Description=DSH-AT hub
After=network.target

[Service]
WorkingDirectory=/opt/dsh-at
Environment=DSH_AT_HUB_SECRET=replace-me
Environment=DSH_AT_HUB_DATA_DIR=/var/lib/dsh-at
StateDirectory=dsh-at
StateDirectoryMode=0700
ReadWritePaths=/var/lib/dsh-at
ExecStart=/usr/bin/node /opt/dsh-at/bin/dsh-at-hub.js --port 43100
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

### Caddy 示例

```caddy
hub.example.com {
  reverse_proxy 127.0.0.1:43100
}
```

Caddy 会同时处理 H5 HTTP 流量和 WebSocket 升级。

## 外网访问

H5 服务本身只监听这台电脑。要从外网访问，可选择：

1. **公网 Hub（多机）** — 在公网服务器上部署 `bin/dsh-at-hub.js` 并放在 HTTPS 后，然后在每台电脑上填写 Hub 地址和 `DSH_AT_HUB_SECRET`。设置页会出现 **Hub** 二维码。手机打开 Hub H5 后会自动连接到所选电脑并配对。
2. **公网 H5 地址（单机）** — 把 H5 端口放在反向代理或隧道后，在设置页填写其 HTTPS 基础地址。设置页会增加 **公网地址** 二维码。

本插件不会创建隧道、DNS 记录或 TLS 证书。没有公网 Hub 或公网地址时，二维码只指向局域网和本机地址。

## 扫码打开

设置页会为每个可用 H5 地址生成二维码：

- 公网地址（如果已配置），
- Hub 地址（如果已配置），
- 局域网地址，
- 本机回环地址。

二维码中包含当前配对码。直接连接主机的 H5 使用 `#pair=<code>` 片段，Hub 主机使用 `#pair=<instanceId>:<code>`；H5 会配对一次，从地址栏移除该片段，然后打开会话列表。配对码与手动配对一样有十分钟有效期，配对成功后会轮换，因此请把二维码当作临时密码。

## DSH 完整网页远程访问

插件保留 DSH 自带的远程连接，不会另造一套所有者凭据。设置页从 DSH 的 `remoteConnection` 服务读取部署状态。当 DSH Web 公告的地址可从其他设备访问时，可以生成单次登录二维码，打开完整的 DSH 网页界面；该票据两分钟后过期。

会话列表中的 **打开完整 DSH 网页** 会通过已配对的 H5 API 请求同一个一次性票据。如果 DSH 远程连接没有为远程设备配置，设置页会显示原因并链接到本机 DSH 网页，H5 按钮会报告同一错误。

## 账户区域入口

DSH 没有提供账户菜单内的官方行级扩展点。插件会：

- 在 `sidebar.footer.action` 注册一个真实操作，并在侧边栏较宽时把它移动到账户启动器旁；
- 通过识别账户菜单的「设置/反馈」图标并克隆菜单行，在账户下拉菜单中尽力添加 **DSH-AT** 行。

如果未来 DSH 改变菜单结构，账户启动器旁的图标仍然可靠。点击任一入口会在 DSH 内打开一个较大的 DSH-AT 面板（约 760×840，可缩放），面板带「在浏览器中打开」和关闭按钮，**Esc** 也可关闭。面板内嵌本机设置页，不会覆盖工作区。如果宿主没有提供浮层插槽，则回退到新标签页；设置页上的 **返回 DSH** 覆盖这条回退路径。插件会先通过宿主路由解析出回环设置地址，因此该面板和「在浏览器中打开」在 DSH 桌面端的 `dsh-app:` 协议下以及 DSH Web 下都能使用。

## 安全模型

- 配对使用六位配对码，有效期十分钟；配对成功会签发一个 180 天的浏览器专用令牌。令牌只在主机上保存 SHA-256 哈希。
- 每个来源地址的配对尝试有限流。Hub 还会按公网客户端地址限流，并在转发时用共享 Hub 密钥为客户端地址签名；主机只接受签名正确的地址。localhost 上的浏览器无法伪造该签名，直接来自 localhost 的请求仍单独计入回环限流桶。
- 本机管理页及其 API 只接受回环客户端、回环 Host 头且没有代理转发头；每个管理请求还必须带 `X-DSH-AT-Admin: 1`，跨站页面发送该头会触发预检并被拦截。局域网中的手机不能读取配对码或 Hub 密钥。
- 管理页只能被自身来源、DSH 桌面壳以及真实 DSH Web 来源（及其同端口的回环别名）嵌入，任意其他 localhost 服务都不能嵌入它。
- 设置页二维码包含当前配对码，属于凭据载体；设置页只在本机可访问，配对成功后配对码会轮换。
- 完整 DSH 登录二维码使用 DSH 自己的一次性远程连接票据；插件不保存、不记录该票据，只在所有者请求时创建，两分钟后过期。
- Hub 使用 `DSH_AT_HUB_SECRET` 校验主机注册；主机在 WebSocket 握手时通过 `x-aihub-secret` 请求头发送密钥。
- 插件同步的上传、列出和合并接口也要求 `x-aihub-secret`；Hub H5 上的浏览器无法读取快照。应用合并结果只能通过本机回环管理接口完成。
- 插件快照在源电脑和 Hub 上分别做一次清理。`apiKey`、`token`、`secret`、`password`、`authorization`、`cookie`、`credential` 等类似凭据的字段会被移除；`apiKeyEnv`、`tokenFile` 这类引用会保留。合并不会删除本机密钥。
- 自动安装缺少的组合包时，只接受与组合包同名、且带明确版本或版本范围的 npm 注册表来源。Git 仓库、压缩包 URL、本地路径和包别名不会从快照自动安装。快照仍然来自另一台电脑；只应用你控制并信任的机器上传的快照。
- 快照和配置的规范化会丢弃 `__proto__`、`constructor`、`prototype` 键，避免构造的快照污染对象原型。
- 插件同步只包含已安装组合包、可寻址插件行和 profile patch 的显式配置覆盖；不会上传会话内容、插件私有数据库/记忆或密钥。
- Hub 不保存主机令牌；令牌由主机签发，并在 H5 的 `Authorization` 头中转发。
- 已配对的浏览器可在该主机上控制会话（读取历史、发送消息、停止运行）。只配对受信任的设备；丢失设备请在主机管理页撤销。
- 局域网直连使用明文 HTTP，不要在不受信任的网络上使用。请使用 HTTPS 的 Hub 或可信 VPN。
- H5 API 使用 Bearer 令牌；CORS 开放，以便一个主机的 H5 调用另一个直连主机的 API。不使用 Cookie 或环境凭据。
- Hub 的公开机器列表（`/health` 和 `/machines`）只返回主机的实例 ID、显示名称和在线状态；列表中不再包含主机版本、连接时间和插件同步状态。
- Hub 是可信中继。它不持久化会话内容，但请求和响应会以明文经过 Hub 进程（位于到 Hub 的 TLS 连接内）。请运行自己的 Hub，不要把私密会话发送到不信任的 Hub。

## 已知限制

- 外网访问不会自动生效：需要在公网服务器部署 Hub，或配置公网 H5 地址。插件刻意不内置第三方隧道。
- 完整 DSH 网页登录二维码需要 DSH 自带的远程连接可从其他设备访问。它不是另一套远程访问实现，也不会改动 DSH 的远程连接设置。
- 没有重新实现原 AI-HUB 的独立 P2P「远程电脑」主机配对协议；完整网页路径使用 DSH 自带的远程连接。
- 账户菜单中的 `DSH-AT` 行是尽力而为的方案，因为 DSH 没有官方菜单行 slot；账户启动器旁的侧栏图标是稳定入口。
- 会话更新使用轮询而非流式；H5 无法回答审批和提问；文件上传、Git、插件管理、定时任务和子代理控制未暴露。
- H5 搜索会使用 DSH 的会话内容索引；如果部署关闭了该索引（`SESSION_QUERY_SEARCH_DISABLED` / `openAt: "never"`），则回退为按会话标题和工作区名称筛选，并在结果中注明。
- 插件同步只会自动安装 npm 注册表来源的组合包；Git、压缩包 URL、本地路径和别名来源不会从快照安装，版本差异只报告而不会自动升级。它也不同步插件私有状态（记忆、数据库、会话等）。

## 文件和状态

- 状态文件：`$DSH_HOME/dsh-at/state.json`（或 `~/.dsh/dsh-at/state.json`），权限 `0600`。
  - 主机标识和名称；
  - 配对码及过期时间；
  - 可选的公网 H5 基础地址；
  - 已哈希的设备令牌；
  - Hub 地址和密钥。
- 插件同步应用前的备份：`$DSH_HOME/dsh-at/plugin-sync-backups/<timestamp>/`，包含应用前的 `cordis.patch.yml` 和 `package.json`。
- H5 源码：`web/`。
- H5 翻译：`web/i18n.js`（英文源字符串 + 中文目录）。
- 主入口：`index.js`。
- 账户启动器旁的客户端入口：`client.js`。
- 主机 HTTP 服务：`lib/server.js`。
- Hub 服务：`lib/hub-server.js`。
- 插件同步模型与合并规则：`lib/plugin-sync.js`。
- 宿主插件同步适配：`lib/plugin-sync-host.js`。
- Hub 插件快照存储：`lib/plugin-sync-store.js`。
- Hub 入口：`bin/dsh-at-hub.js`。
- 宿主 gateway 适配：`lib/gateway.js`。
- 链接与快速配对辅助：`lib/links.js`。
- 二维码渲染：`lib/qr.js`。
- 事件规约：`lib/display.js`。
- 外网部署指南：[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

## API 概览

主机侧，需要配对：

```text
GET  /api/aihub/v1/status
POST /api/aihub/v1/pair                    { code, deviceName }
GET  /api/aihub/v1/me
GET  /api/aihub/v1/sessions
GET  /api/aihub/v1/sessions/search?q=...
POST /api/aihub/v1/session                 创建会话
GET  /api/aihub/v1/session/events?sessionId=...
POST /api/aihub/v1/session/prompt          { sessionId, text, mode? }
POST /api/aihub/v1/session/cancel          { sessionId }
POST /api/aihub/v1/session/rename          { sessionId, title }
POST /api/aihub/v1/session/fork            { sessionId, atSeq? }
POST /api/aihub/v1/remote-ticket           一次性 DSH 完整网页登录票据
```

管理侧，仅本机回环：

```text
GET  /api/aihub/admin/state
POST /api/aihub/admin/pairing/rotate
POST /api/aihub/admin/devices/revoke       { id }
POST /api/aihub/admin/hub                  { url, secret }
POST /api/aihub/admin/name                 { name }
POST /api/aihub/admin/public-url           { url }
POST /api/aihub/admin/remote/ticket        创建一次性 DSH 登录二维码
GET  /api/aihub/admin/plugin-sync          本机快照摘要与能力
GET  /api/aihub/admin/plugin-sync/cloud    读取 Hub 上保存的快照
POST /api/aihub/admin/plugin-sync/upload   上传本机快照
POST /api/aihub/admin/plugin-sync/preview  { instanceIds } 合并并生成本机变更计划
POST /api/aihub/admin/plugin-sync/apply    应用已预览的合并
```

管理侧请求必须带 `X-DSH-AT-Admin: 1`；`POST` 还必须使用 `Content-Type: application/json`。该服务有意不发送 CORS 头。

DSH Web 侧：

```text
GET  /api/dsh-at/open                    重定向到本机回环的 H5 设置页
GET  /api/dsh-at/open?format=json        返回 { adminUrl } 供 DSH 面板使用
```

Hub：

```text
GET  /api/aihub/hub/health
GET  /api/aihub/hub/machines
GET  /api/aihub/hub/plugin-sync/snapshots   列出已保存快照（主机密钥）
POST /api/aihub/hub/plugin-sync/snapshots   保存一台机器的快照（主机密钥）
POST /api/aihub/hub/plugin-sync/merge       合并选中的快照（主机密钥）
GET  /api/aihub/host/:instanceId/api/aihub/v1/*
WS   /api/aihub/hub/ws
```

## 开发

```sh
npm install
npm test
```

本地运行 Hub：

```sh
DSH_AT_HUB_SECRET=test-dsh-at-secret npm run hub
```

原 AI-HUB 移动端插件由 WNLUO 维护，是一个独立项目。本实现与其无隶属关系；它借鉴了出站主机连接、多机选择和显式配对等思路。原 AI-HUB 项目采用 MIT 许可。
