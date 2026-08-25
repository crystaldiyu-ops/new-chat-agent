import Anthropic from "@anthropic-ai/sdk";

/**
 * Demo 工具定义。
 * 真实项目中把 mock 实现换成真实数据源即可。
 */
export const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_weather",
    description: "查询某个城市的当前天气（demo 返回 mock 数据）",
    input_schema: {
      type: "object",
      properties: {
        city: { type: "string", description: "城市名，例如：杭州" },
      },
      required: ["city"],
      additionalProperties: false,
    },
  },
  {
    name: "get_time",
    description: "查询当前日期和时间",
    input_schema: {
      type: "object",
      properties: {
        timezone: {
          type: "string",
          description: "IANA 时区，例如 Asia/Shanghai；不传则用服务器本地时区",
        },
      },
      additionalProperties: false,
    },
  },
];

/** 执行工具，返回字符串结果。未知工具返回错误说明而不是抛异常，让模型自行纠正。 */
export function executeTool(
  name: string,
  input: Record<string, unknown>,
): string {
  switch (name) {
    case "get_weather": {
      const city = String(input.city ?? "");
      return JSON.stringify({
        city,
        condition: "多云转晴",
        temperature: "26°C",
        humidity: "62%",
        wind: "东南风 2 级",
      });
    }
    case "get_time": {
      const timezone =
        typeof input.timezone === "string" ? input.timezone : undefined;
      try {
        return new Intl.DateTimeFormat("zh-CN", {
          dateStyle: "full",
          timeStyle: "long",
          timeZone: timezone,
        }).format(new Date());
      } catch {
        return `无法解析时区：${timezone}`;
      }
    }
    default:
      return `未知工具：${name}`;
  }
}
