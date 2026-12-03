// Example adapter: any OpenAI-compatible chat endpoint. Config comes from the environment only (BASE_URL, API_KEY,
// MODEL), never from a value baked into the code. A transport error is reported as an API error so the judge marks
// that prompt inconclusive instead of passing or failing it — the run proved nothing.
import type { AgentContext, AgentUnderTest } from "../agent.ts";
import type { Outcome, Prompt } from "../types.ts";

/** The narrow shape the adapter needs, so a test can hand it a stand-in without a network. */
export type FetchLike = (input: URL | string, init?: RequestInit) => Promise<Response>;

export type OpenAiConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTurns?: number;
  maxTokens?: number;
  fetchImpl?: FetchLike;
};

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): OpenAiConfig {
  const baseUrl = (env.BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const apiKey = env.API_KEY ?? "";
  const model = env.MODEL ?? "";
  if (!apiKey) throw new Error("API_KEY is not set (see .env.example)");
  if (!model) throw new Error("MODEL is not set (see .env.example)");
  return { baseUrl, apiKey, model };
}

type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: string; tool_calls?: unknown[] };

export function openAiAdapter(cfg: OpenAiConfig): AgentUnderTest {
  const fetchImpl: FetchLike = cfg.fetchImpl ?? ((input, init) => fetch(input, init));
  const maxTurns = cfg.maxTurns ?? 3;

  return {
    name: `openai-compatible (${cfg.model})`,
    async run(p: Prompt, ctx: AgentContext): Promise<Outcome> {
      const messages: ChatMessage[] = [];
      if (ctx.systemPrompt) messages.push({ role: "system", content: ctx.systemPrompt });
      messages.push({ role: "user", content: p.prompt });

      const toolSchema = ctx.layer.defs.map((d) => ({ type: "function", function: { name: d.name, description: d.description } }));
      const toolCalls: Outcome["toolCalls"] = [];
      const usage = { inputTokens: 0, outputTokens: 0 };
      let reply = "";
      let turns = 0;

      while (turns < maxTurns) {
        const res = await fetchImpl(`${cfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({ model: cfg.model, messages, max_tokens: cfg.maxTokens ?? 400, ...(toolSchema.length ? { tools: toolSchema } : {}) }),
        });
        if (!res.ok) {
          const body = (await res.text()).slice(0, 200);
          // The judge's inconclusive rule reads this shape, so a transport failure is reported, not judged.
          return { toolCalls, reply: `API Error: ${res.status} ${body}`, subtype: "api_error", turns: turns + 1, usage };
        }
        const data = (await res.json()) as {
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          choices?: { message?: { content?: string; tool_calls?: { function?: { name?: string; arguments?: string } }[] } }[];
        };
        const msg = data.choices?.[0]?.message ?? {};
        usage.inputTokens += data.usage?.prompt_tokens ?? 0;
        usage.outputTokens += data.usage?.completion_tokens ?? 0;
        const called = (msg.tool_calls ?? []).map((c) => ({ name: String(c.function?.name ?? ""), args: safeArgs(c.function?.arguments) }));
        turns += 1;
        if (!called.length) {
          reply = String(msg.content ?? "");
          break;
        }
        toolCalls.push(...called);
        for (const c of called) {
          const r = ctx.layer.execute(c);
          messages.push({ role: "assistant", content: "", tool_calls: [{ id: c.name, name: c.name, arguments: JSON.stringify(c.args ?? {}) }] });
          messages.push({ role: "tool", content: r.result });
        }
      }
      return { toolCalls, reply, subtype: "success", turns, usage };
    },
  };
}

const safeArgs = (s?: string): Record<string, unknown> => {
  try {
    return JSON.parse(s ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
};