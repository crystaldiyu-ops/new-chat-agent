# chat-agent-demo

基于 Anthropic Messages API 的极简聊天 Agent demo：Web 聊天页 + SSE 流式输出 + 工具调用循环。

## 功能

- 多轮对话（服务端内存保存会话历史）
- 流式输出（SSE，逐字显示）
- 工具调用（agent loop）：`get_weather`（mock 数据）、`get_time`，页面上可见调用过程
- 拒绝/限流/认证失败的错误提示

## 运行

要求 Node 18+。

```bash
npm install

# Anthropic 官方 API
export ANTHROPIC_API_KEY=sk-ant-...
npm run dev

# 或走兼容 Anthropic 协议的网关（按网关要求设置）
export ANTHROPIC_AUTH_TOKEN=... ANTHROPIC_BASE_URL=...
MODEL=qwen3.8-max npm run dev
```

打开 http://localhost:3000 ，试试「杭州今天天气怎么样？」。

## 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `3000` |
| `MODEL` | 模型 ID | `claude-opus-5` |

认证和 `ANTHROPIC_BASE_URL` 由 SDK 自动从环境变量读取。

## 结构

```
src/
├── server.ts          # HTTP 服务、SSE、agent 循环（含 tool_use / pause_turn / refusal 处理）
├── tools.ts           # 工具定义 + 执行器
└── public/index.html  # 聊天 UI（原生 JS，无框架）
```

## 说明

- 会话历史存内存，进程重启即清空（demo 不做持久化）。
- 请求参数保持最小集（model / max_tokens / system / tools / messages），兼容各类网关；接 Anthropic 官方 API 时可按需加 `thinking: { type: "adaptive" }`、`output_config: { effort }` 等参数。
