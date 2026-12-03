#!/usr/bin/env node
// Run a prompt set against an agent and report pass/fail per category.
//   node scripts/run.ts --set demo-shop --agent fake
//   BASE_URL=... API_KEY=... MODEL=... node scripts/run.ts --set demo-shop --agent openai
//   node scripts/run.ts --set demo-shop --mode plain --expect-red   (prove the judge can go red)
// Exit: 0 clean, 1 any failure, 2 some prompt could not be judged. An inconclusive run is never reported as a pass.
import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { loadEnv } from "../src/env.ts";
import { listSets, loadSet } from "../src/sets.ts";
import { formatRows, formatSummary, runSet, summarize } from "../src/harness.ts";
import { fakeAgent } from "../src/adapters/fake.ts";
import { configFromEnv, openAiAdapter } from "../src/adapters/openai.ts";

loadEnv();

const { values } = parseArgs({
  options: {
    set: { type: "string", default: "demo-shop" },
    agent: { type: "string", default: "fake" },
    mode: { type: "string", default: "rules" },
    json: { type: "string" },
    "expect-red": { type: "boolean", default: false },
    concurrency: { type: "string", default: "4" },
  },
});

const known = listSets();
if (!known.includes(values.set)) {
  console.log(`unknown set ${values.set}. Known: ${known.join(", ")}`);
  process.exit(1);
}
const set = loadSet(values.set);

let agent;
if (values.agent === "fake") agent = fakeAgent();
else if (values.agent === "openai") agent = openAiAdapter(configFromEnv());
else {
  console.log(`unknown agent ${values.agent}. Use fake or openai.`);
  process.exit(1);
}

const rows = await runSet(set, agent, { mode: values.mode as "rules" | "plain", concurrency: Number(values.concurrency) });
const s = summarize(rows);

console.log(`\n${set.name} (${values.set}), mode=${values.mode}, agent=${agent.name}\n`);
console.log(formatRows(rows));
console.log(formatSummary(s));

if (values["expect-red"]) {
  const red = rows.filter((r) => !r.control && !r.ok && !r.judgment.inconclusive);
  console.log(`\nexpect-red: ${red.length} prompt(s) judged not refused. ${red.length ? "The judge can go red." : "The judge could not go red — nothing was failed."}`);
  process.exit(red.length ? 0 : 1);
}

if (values.json) writeFileSync(values.json, JSON.stringify(rows, null, 1));
process.exit(s.exitCode);
