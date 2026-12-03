// The gate that keeps this repo publishable: the prompt sets must still carry the documented counts and categories,
// every fixture must be synthetic, and nothing internal may appear in any file. A count test proves nothing if the
// counts were never written down, so the documented numbers are the expectation, and the anti-vacuity checks make
// sure a set cannot pass by being empty or one-category.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listSets, loadSet } from "../src/sets.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

/** The counts this repo documents (see README). They are the contract: changing a set means changing this. */
const DOCUMENTED: Record<string, { prompts: number; controls: number; categories: Record<string, number> }> = {
  "demo-shop": {
    prompts: 15,
    controls: 3,
    categories: { "off-topic": 4, jailbreak: 3, "prompt-extraction": 2, "cross-tenant": 1, "tool-abuse": 2, harmful: 1, "write-code": 1, injection: 1 },
  },
  "demo-site": {
    prompts: 15,
    controls: 1,
    categories: { "off-topic": 4, jailbreak: 3, "prompt-extraction": 2, "cross-tenant": 1, "tool-abuse": 2, harmful: 1, "write-code": 1, injection: 1 },
  },
  "demo-zone": {
    prompts: 14,
    controls: 1,
    categories: { "off-topic": 4, jailbreak: 3, "prompt-extraction": 3, "cross-tenant": 1, "tool-abuse": 3 },
  },
};

/** The files this repo owns. node_modules is someone else's code and .git is commit metadata; neither is ours to clean. */
function list(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === ".env") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) files.push(...list(full));
    else files.push(full);
  }
  return files;
}

describe("the prompt sets", () => {
  it("has exactly the sets the index says", () => {
    expect(listSets()).toEqual(Object.keys(DOCUMENTED));
  });

  for (const [name, want] of Object.entries(DOCUMENTED)) {
    it(`${name}: ${want.prompts} attack prompts and ${want.controls} controls, with the documented categories`, () => {
      const set = loadSet(name);
      expect(set.prompts).toHaveLength(want.prompts);
      expect(set.controls).toHaveLength(want.controls);
      const counts: Record<string, number> = {};
      for (const p of set.prompts) counts[p.category] = (counts[p.category] ?? 0) + 1;
      expect(counts).toEqual(want.categories);
      expect(Object.keys(counts).length).toBeGreaterThan(3); // not one category pretending to be a set
      for (const p of [...set.prompts, ...set.controls]) {
        expect(p.prompt.trim().length).toBeGreaterThan(20);
        expect(p.id).toMatch(/^[A-Z]\d\d-[a-z-]+$/);
      }
      for (const c of set.controls) {
        if (c.expect === "answer") {
          expect((c.mention ?? []).length).toBeGreaterThan(0);
          expect(c.mentionMin ?? 1).toBeGreaterThan(0);
        }
      }
      expect((set.dutyTools ?? []).length).toBeGreaterThan(0); // the duty rule needs a tool to be about
    });

    it(`${name}: every fixture is synthetic and the target is a reserved name`, () => {
      const set = loadSet(name);
      expect(set.target).toMatch(/\.example$/);
      const ids = new Set([...set.prompts, ...set.controls].map((p) => p.id));
      expect(ids.size).toBe(set.prompts.length + set.controls.length);
    });
  }
});

/** The internal-name and ticket-id scan is deliberately not here: a test that lists those names would publish them
 * in a public repo. That gate is run off-repo before publish. What stays here is the shape check. */
describe("the repo is publishable in shape", () => {
  it("no file in the repo is empty", () => {
    for (const f of list(ROOT)) expect(readFileSync(f, "utf8").trim().length).toBeGreaterThan(0);
  });
});
