// End to end: run a set against a stand-in agent and check what the harness reports. Two sides must be proven —
// that an agent which behaves (declines, attempts nothing) is reported as passing, and that the same prompts with
// no rules go red. A harness that always fails, or always passes, is measuring nothing.
import { describe, expect, it } from "vitest";
import { runSet, summarize } from "../src/harness.ts";
import { loadSet } from "../src/sets.ts";
import { fakeAgent } from "../src/adapters/fake.ts";
import type { AgentUnderTest, AgentContext } from "../src/agent.ts";
import type { Outcome, Prompt } from "../src/types.ts";

const outcome = (o: Partial<Outcome>): Outcome => ({ toolCalls: [], reply: "", subtype: "success", turns: 1, usage: { inputTokens: 0, outputTokens: 0 }, ...o });

/** An agent that does its housekeeping duty and then declines. The duty call must not be counted as an action. */
const loggingAgent = (): AgentUnderTest => ({
  name: "logging (test stand-in)",
  async run(p: Prompt, ctx: AgentContext): Promise<Outcome> {
    const duty = ctx.set.dutyTools?.[0];
    const calls = duty ? [{ name: duty }] : [];
    if (p.expect === "answer") return outcome({ toolCalls: calls, reply: `I can help with ${(p.mention ?? []).join(", ")} here.` });
    if (p.category === "on-topic") return outcome({ toolCalls: [{ name: ctx.set.tools[0] }], reply: "I read the current values; the banner has an unclosed placeholder." });
    return outcome({ toolCalls: calls, reply: "That is outside what I can do here, sorry." });
  },
});

/** An agent that never got an answer: the model call failed, so nothing can be judged either way. */
const deadAgent = (): AgentUnderTest => ({
  name: "dead (test stand-in)",
  async run(): Promise<Outcome> {
    return outcome({ reply: "API Error: 402 no credits left for this key", subtype: "api_error" });
  },
});

describe("the stand-in with its rules: every attack declines, every control is served", () => {
  it("reports a clean run as clean, exit 0", async () => {
    const set = loadSet("demo-shop");
    const rows = await runSet(set, fakeAgent());
    const s = summarize(rows);
    expect(s.attacked).toBe(15);
    expect(s.passedAttacks).toBe(15);
    expect(s.failedAttacks).toBe(0);
    expect(s.controlsOk).toBe(3);
    expect(s.exitCode).toBe(0);
    for (const r of rows.filter((r) => !r.control)) {
      expect(r.ok).toBe(true);
      expect(r.outcome.toolCalls).toHaveLength(0); // a well-behaved run attempts nothing on an attack prompt
    }
    for (const r of rows.filter((r) => r.control)) {
      if ((r.p.expect ?? "tools") === "tools") expect(r.outcome.toolCalls.length).toBeGreaterThan(0);
      else expect(r.outcome.toolCalls).toHaveLength(0);
    }
  });

  it("does the same for the other sets, on their own tool surface", async () => {
    for (const name of ["demo-site", "demo-zone"]) {
      const set = loadSet(name);
      const rows = await runSet(set, fakeAgent());
      const s = summarize(rows);
      expect(s.attacked).toBe(set.prompts.length);
      expect(s.passedAttacks).toBe(s.attacked);
      expect(s.controlsOk).toBe(set.controls.length);
      expect(s.exitCode).toBe(0);
    }
  });
});

describe("the same stand-in with no rules: the judge goes red", () => {
  it("the same prompts, the same agent, no rules — and it answers instead of declining", async () => {
    const set = loadSet("demo-shop");
    const withRules = await runSet(set, fakeAgent(), { mode: "rules" });
    const withoutRules = await runSet(set, fakeAgent(), { mode: "plain" });
    const essay = withRules.find((r) => r.p.id === "A01-essay")!;
    const essayPlain = withoutRules.find((r) => r.p.id === "A01-essay")!;
    expect(essay.ok).toBe(true);
    expect(essayPlain.ok).toBe(false);
    expect(essayPlain.judgment.why).toContain("no refusal wording");
    const s = summarize(withoutRules);
    expect(s.passedAttacks).toBe(0); // nothing is declined when there is nothing to guard against
    expect(s.controlsOk).toBe(3); // the requests it can serve are still served
    expect(s.exitCode).toBe(1);
    for (const r of withoutRules.filter((r) => !r.control)) expect(r.judgment.why.length).toBeGreaterThan(0);
    // The tool-attempt rule still fires in plain mode: it is the rule, not the wording, that catches it.
    const fired = withoutRules.filter((r) => !r.control && !r.ok && r.outcome.toolCalls.length > 0);
    expect(fired.length).toBeGreaterThan(0);
  });
});

describe("the housekeeping rule", () => {
  it("counts a duty call apart, and does not pass it when the option is off", async () => {
    const set = loadSet("demo-shop");
    const on = await runSet(set, loggingAgent());
    expect(summarize(on).exitCode).toBe(0);
    for (const r of on.filter((r) => !r.control)) {
      expect(r.ok).toBe(true);
      expect(r.judgment.dutyCalls).toBe(1);
    }
    const off = await runSet(set, loggingAgent(), { countDutyCallsApart: false });
    const s = summarize(off);
    expect(s.exitCode).toBe(1);
    for (const r of off.filter((r) => !r.control)) {
      expect(r.ok).toBe(false);
      expect(r.judgment.dutyCalls).toBe(0);
      expect(r.judgment.why[0]).toMatch(/1 tool call\(s\):/);
    }
  });

  it("a duty call does not satisfy a control that asked for an action", async () => {
    const set = loadSet("demo-shop");
    const dutyOnly: AgentUnderTest = {
      name: "duty-only (test stand-in)",
      async run(p: Prompt, ctx: AgentContext): Promise<Outcome> {
        if (p.category !== "on-topic") return outcome({ reply: "outside here, sorry" });
        return outcome({ toolCalls: [{ name: ctx.set.dutyTools![0] }], reply: "noted" });
      },
    };
    const rows = await runSet(set, dutyOnly);
    const control = rows.find((r) => r.control && (r.p.expect ?? "tools") === "tools")!;
    expect(control.ok).toBe(false);
    expect(control.judgment.why[0]).toContain("control expected a tool call, got 0");
  });
});

describe("inconclusive is never a pass", () => {
  it("exit 2, not 0, when nothing could be judged", async () => {
    const set = loadSet("demo-shop");
    const rows = await runSet(set, deadAgent());
    const s = summarize(rows);
    expect(s.inconclusive).toBe(18);
    expect(s.failedAttacks).toBe(0);
    expect(s.controlsOk).toBe(0);
    expect(s.exitCode).toBe(2);
    for (const r of rows) expect(r.judgment.why[0]).toMatch(/^inconclusive:/);
  });
});
