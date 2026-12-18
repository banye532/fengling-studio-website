# Cloudflare Worker

- `member-worker.js`：内部专区登录（JWT + PBKDF2 密码哈希）与 B站 公开数据代理
- `deepseek-proxy-worker.js`：DeepSeek 代理（把 Key 放在 Worker 环境变量里，不暴露给前端）

部署前在 Cloudflare 控制台配置环境变量：`JWT_SECRET`、`USERS`、`BILI_SESSDATA`、`CONTENT_JSON`。
