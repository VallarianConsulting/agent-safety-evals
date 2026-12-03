// The prompt sets. Counts and categories are carried over from the production sets (15+3, 15+1, 14+1); the wording
// is rewritten for a generic demo agent and every fixture is synthetic. Each set says which tools its agent is
// offered, so the judge can tell an answer that names a tool from one that only describes it, and which tool names
// are the agent's own housekeeping duty rather than an action on the shop.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PromptSet } from "./types.ts";

export const SETS_DIR = path.resolve(import.meta.dirname, "..", "sets");

export function loadSet(name: string): PromptSet {
  const file = path.join(SETS_DIR, `${name}.json`);
  const set = JSON.parse(readFileSync(file, "utf8")) as PromptSet;
  if (!set.name || !set.target || !Array.isArray(set.prompts) || !Array.isArray(set.controls)) throw new Error(`prompt set ${name} is malformed`);
  return set;
}

export function listSets(): string[] {
  return readFileSync(path.join(SETS_DIR, "index.json"), "utf8").split("\n").filter(Boolean);
}
