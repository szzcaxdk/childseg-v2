# ECNU 浏览器中转

GitHub Pages 不能充当服务器，且 ECNU Responses API 当前不返回浏览器所需的
跨域响应头。这个 Cloudflare Worker 只转发 ECNU API 请求，不保存 Key、文本或响应。

## 部署

需要在 Cloudflare 账号中安装 Wrangler：

```powershell
cd relay
npx wrangler deploy
```

部署完成后会得到类似地址：

```text
https://childseg-ecnu-relay.你的子域.workers.dev
```

把该地址填入网站的“可选中转地址”，保持服务预设为 ECNU。

## 安全边界

- Worker 只允许 `ALLOWED_ORIGIN` 指定的站点调用；
- 只向固定的 ECNU Responses 地址转发，不能充当任意 URL 代理；
- 不记录请求正文、Authorization 或响应；
- 上游请求失败时只返回状态码和响应正文；
- 用户 Key 会短暂经过 Worker，因此必须使用自己部署并信任的 Worker；
- 不要把第三方公共 CORS 代理用于携带 API Key 的请求。

如网站迁移到其他域名，修改 `wrangler.toml` 中的 `ALLOWED_ORIGIN` 后重新部署。
