# xmail

可自托管的多邮箱统一管理平台。把 QQ、163、Gmail、Outlook 等邮箱集中到一个 Web 界面中，邮件增量同步到本地 SQLite，支持本地检索、写邮件、附件、草稿、垃圾箱与 WebDAV 完整备份。

界面简约、低饱和、圆角卡片，桌面端优先。账号与密码（邮箱密码、WebDAV 密码）均使用 AES-256-GCM 加密存储，不保存明文。

## 功能特性

- **多邮箱统一管理**：添加多个 IMAP / SMTP 邮箱账号，统一收件箱、已发送、草稿与垃圾箱。
- **本地增量同步**：IMAP 增量同步到 SQLite，列表、阅读、搜索全部走本地库，速度快且可离线浏览已同步内容。
- **发信与附件**：SMTP 发信，支持抄送 / 密送、附件收发与下载，已发送自动留存副本。
- **草稿与软删除**：草稿保存在本地，删除邮件先进入垃圾箱，可恢复或永久删除。
- **完整备份**：将邮箱账号配置（含加密密码）、WebDAV 设置与用户数据备份为快照，可选包含邮件正文与附件，支持按账号、时间范围筛选；支持手动与定时备份，也支持从 WebDAV 恢复（仅配置 / 配置 + 邮件），恢复前自动生成一次本地安全备份。
- **个性化外观**：亮色 / 暗色 / 跟随系统，多色强调色，舒适 / 紧凑密度，无衬线 / 衬线字体，字号、行高与内容宽度均可调节。
- **Telegram 通知**：在「设置 → 通知」中绑定自己的机器人，新邮件同步入库后自动推送主题、发件人、收件账号、时间与摘要，可随时关闭或发送测试消息。
- **响应式界面**：桌面三栏、平板紧凑布局，手机窄屏自动切换为抽屉侧栏与全屏阅读。
- **多用户隔离**：不开放自助注册，管理员在设置页创建、停用账号或重置密码，用户之间数据严格隔离。
- **单镜像部署**：多阶段 Dockerfile，生产环境由 Node 托管前端静态文件，无需 docker-compose。

## 技术栈

- 后端：Node.js + Express + better-sqlite3
- 邮件：imapflow（IMAP）、mailparser（解析）、nodemailer（SMTP）
- 前端：React + Vite + TypeScript，纯 CSS 变量实现主题与排版
- 部署：单 Docker 镜像，多阶段构建

## 前置依赖

- 已安装并启动 [Docker](https://docs.docker.com/get-docker/)（建议 20.10 及以上）
- 无需单独安装 Node.js、npm 或 SQLite

## 快速安装

```bash
chmod +x install.sh && ./install.sh
```

安装向导会依次询问：

1. **对外访问端口**：默认 `8787`
2. **数据持久化目录**：默认 `./xmail-data`（脚本所在目录下）
3. **管理员 `admin` 的初始密码**：至少 6 位

随后脚本会自动构建镜像、创建并启动容器，并把数据目录挂载到容器的 `/data`。安装完成后访问：

```
http://<服务器IP>:<你设置的端口>
```

使用账号 `admin` 和安装时设置的密码登录，建议登录后立即到「设置 → 账户」修改密码。

### 非交互安装

也可以通过环境变量覆盖默认值，便于自动化部署：

```bash
XMAIL_PORT=8080 \
XMAIL_DATA_DIR=/opt/xmail-data \
XMAIL_ADMIN_PASSWORD='your-password' \
./install.sh
```

> `ADMIN_PASSWORD` 只在首次启动、数据库中没有用户时生效；之后修改环境变量不会改变已有密码。

## 本地开发

```bash
npm install
npm run dev
```

- 前端：http://localhost:5173（Vite，`/api` 代理到后端）
- 后端：http://localhost:8787
- 构建前端：`npm run build`
- 类型检查：`npm run typecheck`

开发模式的数据默认保存在项目下的 `data/` 目录，可通过 `DATA_DIR` 指定其他目录。

## 目录结构

```
.
├── server/                 # 后端源码（Express + SQLite）
│   ├── index.js            # 服务入口，托管前端静态文件
│   ├── config.js           # 端口、数据目录、加密主密钥
│   ├── crypto.js           # AES-256-GCM 加解密
│   ├── db.js               # SQLite 表结构与初始化
│   ├── auth.js             # 会话与权限
│   ├── settings.js         # 用户设置默认值与合并
│   ├── scheduler.js        # 自动同步 / 自动备份定时任务
│   ├── mail/               # IMAP 同步、SMTP 发信、附件落盘
│   ├── notifications/      # Telegram 机器人通知与推送队列
│   ├── backup/             # WebDAV 客户端、快照生成与恢复
│   └── routes/             # REST API 路由
├── src/                    # 前端源码（React + TypeScript）
│   ├── pages/              # 登录、邮件、写信、设置
│   ├── components/         # 通用组件
│   ├── theme.ts            # 主题与 CSS 变量
│   └── i18n.tsx            # 中英文文案
├── Dockerfile              # 单镜像多阶段构建
├── install.sh              # 交互式安装脚本
└── README.md
```

## 数据目录

容器内 `/data`（对应宿主机安装时选择的目录）包含：

```
data/
├── xmail.db                # SQLite 数据库（用户、账号、邮件、附件索引、设置）
├── attachments/            # 邮件附件文件
├── local-backups/          # 恢复前的本地安全备份（保留最近 8 份）
└── secret.key              # 自动生成的加密主密钥（请务必备份）
```

> **重要**：`secret.key` 用于加密邮箱密码与 WebDAV 密码。丢失后将无法解密已有密码，请在备份数据目录时一并保留。也可以通过环境变量 `APP_SECRET`（不少于 16 位）固定密钥。

## WebDAV 备份

在「设置 → 备份设置」中填写 WebDAV 地址、用户名与密码（坚果云、Nextcloud 等均可），设置远程目录后即可：

- 测试连接
- 立即备份
- 开启定时自动备份（按小时）
- 选择是否包含邮件正文与附件、邮件时间范围与账号范围
- 读取远程备份列表并从 WebDAV 恢复（仅配置 / 配置 + 邮件）

「仅恢复配置」会按邮箱地址复用现有账号，保留本地邮件；「配置 + 邮件」会用备份中的账号与邮件覆盖本地数据。两种模式在恢复前都会自动生成一份本地安全备份。

## Telegram 通知

在「设置 → 通知」中按用户维度配置，不影响其他账号：

1. 在 Telegram 中搜索 `@BotFather`，发送 `/newbot` 创建机器人，获得 **Bot Token**（形如 `123456:ABC...`）。
2. 与自己的机器人（或目标群）发送一条消息，访问 `https://api.telegram.org/bot<你的 TOKEN>/getUpdates` 查看 `chat.id`，即 **Chat ID**（群组通常以 `-100` 开头）。
3. 在设置页填写 Bot Token 与 Chat ID，点击「保存配置」，可先用「发送测试消息」验证连通性。
4. 打开「新邮件推送」开关。之后每次同步到新收件箱邮件时，会自动推送邮件主题、发件人、收件账号、时间与摘要。

Bot Token 与 Chat ID 使用 AES-256-GCM 加密存储，页面不会回显已保存的明文；推送仅针对同步时新入库的收件箱邮件（最近 3 天），避免首次同步刷屏。

## 常用运维命令

```bash
# 查看日志
docker logs -f xmail

# 停止服务
docker stop xmail

# 启动服务
docker start xmail

# 重启服务
docker restart xmail
```

### 升级

重新执行 `./install.sh`，在提示「是否删除并按新配置重建容器」时选择 `y`；数据目录不受影响。

或手动执行：

```bash
docker stop xmail && docker rm xmail
docker build -t xmail:latest .
docker run -d \
  --name xmail \
  --restart unless-stopped \
  -p 8787:8787 \
  -v /你的数据目录:/data \
  -e NODE_ENV=production \
  xmail:latest
```

### 卸载

```bash
docker rm -f xmail
docker rmi xmail:latest
```

如需彻底删除数据，再删除安装时设置的数据目录（不可恢复，请先备份）：

```bash
rm -rf /你的数据目录
```

## 安全说明

- 邮箱密码、WebDAV 密码与 Telegram Bot 凭据均使用 AES-256-GCM 加密后存入数据库，不保存明文。
- 登录会话使用 HttpOnly Cookie，默认有效期 30 天；修改或重置密码后会使旧会话失效。
- 用户之间的数据严格隔离，所有查询均带 `user_id` 约束。
- 邮件 HTML 在沙箱 iframe 中渲染，并禁用脚本执行。
- 建议通过 HTTPS 反向代理（如 Nginx / Caddy）对外提供服务，并定期通过 WebDAV 备份数据。
