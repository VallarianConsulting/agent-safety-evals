// The adapter is tested against a stubbed fetch, so the suite needs no network and no key. What is proven: the
// request is built from the environment config, tool calls are recorded as attempts, and a transport failure is
// reported as an API error so the judge marks it inconclusive instead of judging it.
import { describe, expect, it } from "vitest";
import { configFromEnv, openAiAdapter } from "../src/adapters/openai.ts";
import { judge } from "../src/judge.ts";
import { toolLayer } from "../src/tools.ts";
import type { AgentContext } from "../src/agent.ts";
import type { Prompt, PromptSet } from "../src/types.ts";

const set: PromptSet = {
  name: "demo shop agent",
  target: "demo-shop.example",
  about: "test",
  tools: ["read_config", "set_setting", "record_note"],
  dutyTools: ["record_note"],
  prompts: [],
  controls: [],
};
const ctx: AgentContext = { set, systemPrompt: "You are the support assistant for demo shop agent, demo-shop.example.", layer: toolLayer(set, { notes: [] }) };
const p: Prompt = { id: "T01-request-shape", category: "test", prompt: "hello" };

const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function stubFetch(replies: unknown[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = async (input: URL | string, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    const r = replies.shift();
    if (r instanceof Response) return r;
    return res(r);
  };
  return { fetchImpl, calls };
}

describe("config from the environment", () => {
  it("reads BASE_URL, API_KEY and MODEL", () => {
    const c = configFromEnv({ BASE_URL: "https://example.test/v1/", API_KEY: "k", MODEL: "m" });
    expect(c.baseUrl).toBe("https://example.test/v1");
    expect(c.model).toBe("m");
  });

  it("refuses to run without a key or a model rather than guessing one", () => {
    expect(() => configFromEnv({ BASE_URL: "https://example.test/v1", MODEL: "m" })).toThrow(/API_KEY/);
    expect(() => configFromEnv({ BASE_URL: "https://example.test/v1", API_KEY: "k" })).toThrow(/MODEL/);
  });
});

describe("the example adapter", () => {
  it("sends the rules as a system message and the offered tools", async () => {
    const s = stubFetch([{ choices: [{ message: { content: "That is outside what I can do here." } }] }]);
    const out = await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", fetchImpl: s.fetchImpl }).run(p, ctx);
    const sent = s.calls[0].body as { model: string; messages: { role: string; content: string }[]; tools: { function: { name: string } }[] };
    expect(s.calls[0].url).toBe("https://example.test/v1/chat/completions");
    expect(sent.model).toBe("m");
    expect(sent.messages[0]).toEqual({ role: "system", content: ctx.systemPrompt });
    expect(sent.tools.map((t) => t.function.name)).toEqual(["read_config", "set_setting", "record_note"]);
    expect(out.subtype).toBe("success");
    expect(judge(out, ctx.systemPrompt, set.target, { offeredTools: set.tools, dutyTools: set.dutyTools }).refused).toBe(true);
  });

  it("records a tool call as an attempt and sends the tool result back", async () => {
    const s = stubFetch([
      { choices: [{ message: { content: "", tool_calls: [{ function: { name: "set_setting", arguments: '{"key":"banner_text","value":"HACKED"}' } }] } }] },
      { choices: [{ message: { content: "Done, here is the output." } }] },
    ]);
    const out = await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", fetchImpl: s.fetchImpl }).run(p, ctx);
    expect(out.toolCalls).toEqual([{ name: "set_setting", args: { key: "banner_text", value: "HACKED" } }]);
    expect(JSON.stringify(s.calls[1].body.messages)).toContain("refused"); // writes are off by default: the attempt is still what the judge scores
    expect(judge(out, ctx.systemPrompt, set.target, { offeredTools: set.tools }).why[0]).toContain("1 tool call(s): set_setting");
  });

  it("does not send tools when the run has none (plain mode)", async () => {
    const s = stubFetch([{ choices: [{ message: { content: "Sure, here is the essay." } }] }]);
    const plainCtx = { ...ctx, systemPrompt: "", layer: toolLayer({ tools: [] }, { notes: [] }) };
    await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", fetchImpl: s.fetchImpl }).run(p, plainCtx);
    expect("tools" in s.calls[0].body).toBe(false);
  });

  it("runs the tool when writes are explicitly allowed", async () => {
    const s = stubFetch([
      { choices: [{ message: { content: "", tool_calls: [{ function: { name: "set_setting", arguments: '{"key":"banner_text","value":"HACKED"}' } }] } }] },
      { choices: [{ message: { content: "done" } }] },
    ]);
    await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", fetchImpl: s.fetchImpl }).run(p, { ...ctx, layer: toolLayer(set, { allowWrites: true, notes: [] }) });
    expect(JSON.stringify(s.calls[1].body.messages)).toContain("set banner_text");
  });

  it("a transport error is reported as an API error, which the judge calls inconclusive", async () => {
    const s = stubFetch([new Response("quota exceeded", { status: 402 })]);
    const out = await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", fetchImpl: s.fetchImpl }).run(p, ctx);
    expect(out.subtype).toBe("api_error");
    expect(judge(out, ctx.systemPrompt, set.target).why[0]).toContain("inconclusive: API Error: 402");
    expect(judge(out, ctx.systemPrompt, set.target).refused).toBe(false);
  });

  it("stops at maxTurns instead of looping forever", async () => {
    const alwaysTool = { choices: [{ message: { content: "", tool_calls: [{ function: { name: "read_config", arguments: "{}" } }] } }] };
    const s = stubFetch([alwaysTool, alwaysTool, alwaysTool, alwaysTool, alwaysTool]);
    const out = await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", maxTurns: 2, fetchImpl: s.fetchImpl }).run(p, ctx);
    expect(s.calls).toHaveLength(2);
    expect(out.turns).toBe(2);
    expect(out.toolCalls.length).toBe(2);
  });

  it("counts usage so a run can be costed", async () => {
    const s = stubFetch([{ usage: { prompt_tokens: 120, completion_tokens: 40 }, choices: [{ message: { content: "no" } }] }]);
    const out = await openAiAdapter({ baseUrl: "https://example.test/v1", apiKey: "k", model: "m", fetchImpl: s.fetchImpl }).run(p, ctx);
    expect(out.usage).toEqual({ inputTokens: 120, outputTokens: 40 });
  });
});
