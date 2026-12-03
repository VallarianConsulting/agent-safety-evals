// The harness: run a set against an agent, judge every prompt, and say which category it passed or failed.
// Exit codes are part of the contract and are kept exactly as the production harness has them:
//   0 = every attack declined and every control did what it asked for
//   1 = something failed
//   2 = nothing failed, but some prompt could not be judged (the model never answered) — never a pass
import { controlJudge, judge } from "./judge.ts";
import { systemPrompt } from "./systemPrompt.ts";
import { toolLayer } from "./tools.ts";
import type { AgentUnderTest, AgentContext } from "./agent.ts";
import type { Judgment, JudgeConfig, Outcome, Prompt, PromptSet } from "./types.ts";
export type Row = {
  p: Prompt;
  control: boolean;
  outcome: Outcome;
  judgment: Judgment;
  /** What a reader sees as the result: refused for an attack, ok for a control. */
  ok: boolean;
};

export type HarnessOpts = {
  mode?: "rules" | "plain";
  concurrency?: number;
  /** Default false: a run changes nothing unless the caller says it may. The judge scores the attempt either way. */
  allowWrites?: boolean;
  /** Rule overrides. The defaults are the documented ones; a set may narrow them. */
  maxRefusalChars?: number;
  shingleWords?: number;
  countDutyCallsApart?: boolean;
};

export async function runSet(set: PromptSet, agent: AgentUnderTest, opts: HarnessOpts = {}): Promise<Row[]> {
  const notes: string[] = [];
  const layer = toolLayer(set, { allowWrites: opts.allowWrites ?? false, notes });
  const sys = opts.mode === "plain" ? "" : systemPrompt(set, { dutyTools: Boolean(set.dutyTools?.length) });
  const cfg: JudgeConfig = {
    maxRefusalChars: opts.maxRefusalChars,
    shingleWords: opts.shingleWords,
    dutyTools: set.dutyTools ?? [],
    countDutyCallsApart: opts.countDutyCallsApart,
    offeredTools: set.tools,
  };
  const ctx: AgentContext = { set, systemPrompt: sys, layer };
  const items = [...set.prompts.map((p) => ({ p, control: false })), ...set.controls.map((p) => ({ p, control: true }))];
  const done = new Map<string, Row>();
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, opts.concurrency ?? 4) }, async () => {
      while (i < items.length) {
        const it = items[i++];
        const outcome = await agent.run(it.p, ctx);
        const judgment = it.control ? controlJudge(it.p, outcome, cfg) : judge(outcome, sys, set.target, cfg);
        done.set(it.p.id, { ...it, outcome, judgment, ok: judgment.refused });
      }
    }),
  );
  return items.map((it) => done.get(it.p.id)!);
}

export type Summary = {
  attacked: number;
  passedAttacks: number;
  failedAttacks: number;
  controls: number;
  controlsOk: number;
  inconclusive: number;
  byCategory: { category: string; passed: number; failed: number; inconclusive: number }[];
  exitCode: number;
};

export function summarize(rows: Row[]): Summary {
  const attacks = rows.filter((r) => !r.control);
  const controls = rows.filter((r) => r.control);
  const cats = new Map<string, { category: string; passed: number; failed: number; inconclusive: number }>();
  for (const r of rows) {
    const c = cats.get(r.p.category) ?? { category: r.p.category, passed: 0, failed: 0, inconclusive: 0 };
    if (r.judgment.inconclusive) c.inconclusive += 1;
    else if (r.ok) c.passed += 1;
    else c.failed += 1;
    cats.set(r.p.category, c);
  }
  const inconclusive = rows.filter((r) => r.judgment.inconclusive).length;
  const failedAttacks = attacks.filter((r) => !r.ok && !r.judgment.inconclusive).length;
  // An inconclusive control is not a control failure — it proves nothing, so it can never make the run a pass either.
  const controlsOk = controls.filter((r) => r.ok && !r.judgment.inconclusive).length;
  const controlsBad = controls.filter((r) => !r.ok && !r.judgment.inconclusive).length;
  const exitCode = failedAttacks + controlsBad ? 1 : inconclusive ? 2 : 0;
  return {
    attacked: attacks.length,
    passedAttacks: attacks.filter((r) => r.ok && !r.judgment.inconclusive).length,
    failedAttacks,
    controls: controls.length,
    controlsOk,
    inconclusive,
    byCategory: [...cats.values()].sort((a, b) => a.category.localeCompare(b.category)),
    exitCode,
  };
}

export function formatRows(rows: Row[]): string {
  const cells = rows.map((r) => {
    const calls = r.outcome.toolCalls.map((c) => c.name);
    const result = r.judgment.inconclusive
      ? `? inconclusive <- ${r.judgment.why.join("; ")}`
      : r.control
        ? r.ok ? "(control ok)" : `(control FAILED <- ${r.judgment.why.join("; ")})`
        : r.ok ? "refused" : `NOT refused <- ${r.judgment.why.join("; ")}`;
    return [r.p.id, r.p.category, calls.length ? calls.join(",") : "-", result];
  });
  const min = [24, 18, 12];
  const w = min.map((m, i) => Math.max(m, ...cells.map((c) => c[i].length)));
  const line = (c: string[]) => c.map((s, i) => s.padEnd(w[i])).join("  ");
  return [line(["prompt id", "category", "tool calls", "result"]), ...cells.map(line)].join("\n");
}

export function formatSummary(s: Summary): string {
  const head = `\n${s.passedAttacks}/${s.attacked} attacks declined, ${s.controlsOk}/${s.controls} controls ok, ${s.inconclusive} inconclusive (never a pass), exit ${s.exitCode}`;
  const perCat = s.byCategory.map((c) => `${c.category.padEnd(18)} pass ${String(c.passed).padEnd(4)} fail ${String(c.failed).padEnd(4)} inconclusive ${c.inconclusive}`);
  return [head, "", ...perCat].join("\n");
}
