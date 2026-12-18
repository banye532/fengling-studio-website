# 风铃工作室官网

风铃工作室的官方网站与配套网页源码。网站是一个**单文件静态站**（`index.html`），部署在 [Surge](https://surge.sh)，另有 App 下载页、站点状态台和一个 Cloudflare Worker 后端。

- 在线访问：<https://fengling-studio.surge.sh>
- App 下载页：<https://fengling-studio.surge.sh/app/>
- 站点状态台：<https://fengling-status.surge.sh>

## 功能

- 首页 / 工作室介绍 / 团队成员 / 业务范围 / 发展历程 / 联系我们
- 团队成员页展示 B站 头像与数据（粉丝、投稿、播放、获赞），带快照 + 尝试实时刷新
- 右下角 AI 助手（DeepSeek，流式回答）
- 深色 / 浅色主题切换（记住选择）
- 顶部时间、高德实时天气、站点访问量
- 点击水波光晕、页面切换与主题切换动画
- 安卓 App 下载入口（含二维码）
- `status/` 目录：多站点状态台（在线检测、访问量、延迟、在线率）
- `worker/` 目录：Cloudflare Worker（内部专区登录 / B站数据接口 / DeepSeek 代理）

## 目录结构

```
index.html            官网主页面（单文件：HTML + CSS + JS）
version.json          App 更新检查用的版本信息
app/                  App 下载页（index.html、二维码、图标、安装包）
preview/index.html    预览版（另一套设计的试验页面）
status/index.html     站点状态台
worker/member-worker.js    Cloudflare Worker：登录 + B站数据
worker/deepseek-proxy-worker.js  Cloudflare Worker：DeepSeek 代理示例
```

## 本地修改与部署

没有构建步骤，改 `index.html` 后直接上传即可：

```bash
npm install -g surge
surge ./ fengling-studio.surge.sh
```

### 需要替换的配置

源码中所有敏感配置都换成了占位符，使用前请改成你自己的：

| 位置 | 占位符 | 说明 |
|---|---|---|
| `index.html`（以及 `preview/index.html`） | `YOUR_AMAP_KEY` | 高德 Web 服务 Key，用于定位与天气 |
| `index.html` | `YOUR_DEEPSEEK_API_KEY` | DeepSeek API Key，用于 AI 助手 |
| `index.html` | `https://YOUR-WORKER.workers.dev` | 自己部署的 Worker 地址（团队成员实时数据） |

> 注意：AI Key 写在网页里是会被访客看到的。想真正隐藏，需要放到后端（Cloudflare Worker 或其它服务器）代为请求，仓库里的 `worker/deepseek-proxy-worker.js` 就是一个示例。

### Cloudflare Worker 环境变量

`worker/member-worker.js` 依赖以下变量（在 Cloudflare 控制台里设置）：

- `JWT_SECRET`：登录令牌签名密钥
- `USERS`：用户列表 JSON，密码为 PBKDF2 哈希
- `BILI_SESSDATA`：B站登录 Cookie（用于读取播放量，可选）
- `CONTENT_JSON`：内部专区内容（可选）

B站 Cookie 属于敏感信息，**不要提交到仓库**。

## 已知限制

- 页面通过静态托管 + 公共 API 工作；`workers.dev` 在国内大部分网络不可访问
- 网站没有接入后端数据库，团队成员数据会回退到内置快照
- `*.surge.sh` 子域名默认禁止搜索引擎收录

## 开源协议

[MIT](LICENSE)
