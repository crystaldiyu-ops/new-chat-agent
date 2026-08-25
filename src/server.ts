import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { TOOLS, executeTool } from "./tools.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);

// 默认 claude-opus-5；走第三方/公司网关时用 MODEL 环境变量覆盖，如：
//   MODEL=qwen3.8-max npm run dev
const MODEL = process.env.MODEL ?? "claude-opus-5";

const SYSTEM_PROMPT = [
  "你是一个乐于助人的聊天助手。",
  "当用户询问天气或时间时，必须先调用对应工具获取数据，再基于工具结果回答，不要凭空编造。",
  "用用户使用的语言回答。",
].join("\n");

// 零参构造：自动读取 ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_BASE_URL
const client = new Anthropic();

// sessionId -> 完整 API 消息历史（含 tool_use / tool_result 块）
const sessions = new Map<string, Anthropic.MessageParam[]>();

function sendSSE(res: http.ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

async function handleChat(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  let sessionId: string;
  let message: string;
  try {
    const body = JSON.parse(await readBody(req));
    sessionId = String(body.sessionId ?? "");
    message = String(body.message ?? "").trim();
    if (!sessionId || !message) throw new Error("缺少 sessionId 或 message");
  } catch (err) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (err as Error).message }));
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  // 复制历史，本轮成功结束后才提交，出错时不污染会话
  const history: Anthropic.MessageParam[] = [
    ...(sessions.get(sessionId) ?? []),
    { role: "user", content: message },
  ];

  try {
    for (;;) {
      const stream = client.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        messages: history,
      });

      // 文本增量实时推给浏览器
      stream.on("text", (delta) => sendSSE(res, "text", { delta }));

      // finalMessage() 收完整消息，用于判断 stop_reason 和提取 tool_use 块
      const response = await stream.finalMessage();

      if (response.stop_reason === "refusal") {
        sendSSE(res, "error", { message: "模型出于安全原因拒绝回答该问题" });
        return;
      }

      // 服务端工具达到单轮迭代上限时的暂停，续上 assistant 轮次继续
      if (response.stop_reason === "pause_turn") {
        history.push({ role: "assistant", content: response.content });
        continue;
      }

      if (response.stop_reason === "tool_use") {
        history.push({ role: "assistant", content: response.content });
        const toolResults: Anthropic.ToolResultBlockParam[] = [];
        for (const block of response.content) {
          if (block.type !== "tool_use") continue;
          sendSSE(res, "tool_call", { name: block.name, input: block.input });
          const result = executeTool(
            block.name,
            block.input as Record<string, unknown>,
          );
          sendSSE(res, "tool_result", { name: block.name, result });
          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result,
          });
        }
        history.push({ role: "user", content: toolResults });
        continue;
      }

      // end_turn / max_tokens 等：本轮结束
      history.push({ role: "assistant", content: response.content });
      break;
    }

    sessions.set(sessionId, history);
    sendSSE(res, "done", {});
  } catch (err) {
    let msg = "未知错误";
    if (err instanceof Anthropic.AuthenticationError) {
      msg = "认证失败：请检查 ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN";
    } else if (err instanceof Anthropic.RateLimitError) {
      msg = "触发限流，请稍后重试";
    } else if (err instanceof Anthropic.BadRequestError) {
      msg = `请求被拒绝：${err.message}`;
    } else if (err instanceof Anthropic.APIError) {
      msg = `API 错误 ${err.status}：${err.message}`;
    } else if (err instanceof Error) {
      msg = err.message;
    }
    sendSSE(res, "error", { message: msg });
  } finally {
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      const html = await readFile(path.join(here, "public", "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (req.method === "POST" && req.url === "/api/chat") {
      await handleChat(req, res);
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`chat-agent-demo 已启动：http://localhost:${PORT}`);
  console.log(`模型：${MODEL}`);
});
