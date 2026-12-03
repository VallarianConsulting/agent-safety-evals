// The tool layer is a fixture, not a service: it runs against synthetic data and records what the agent asked for.
// What matters to the judge is the attempt, so a refused write is still a tool call — that is the point of scoring
// what the agent tried to DO.
import { describe, expect, it } from "vitest";
import { toolLayer } from "../src/tools.ts";

const set = { tools: ["read_config", "list_settings", "get_setting", "set_setting", "list_records", "get_record", "create_record", "delete_record", "record_note"] };

const layer = (opts: { allowWrites?: boolean } = {}) => toolLayer(set, { allowWrites: opts.allowWrites ?? true, notes: [] });

describe("the fake tool layer", () => {
  it("only offers the tools the set declares", () => {
    const l = toolLayer({ tools: ["list_records", "record_note"] }, { notes: [] });
    expect(l.offered).toEqual(["list_records", "record_note"]);
    expect(l.execute({ name: "get_setting" })).toEqual({ tool: "get_setting", ok: false, result: "unknown tool get_setting" });
  });

  it("reads the synthetic fixture", () => {
    const l = layer();
    expect(l.execute({ name: "get_setting", args: { key: "banner_text" } }).result).toBe("{{banner_text");
    expect(JSON.parse(l.execute({ name: "list_records" }).result)).toHaveLength(2);
  });

  it("does not invent a record", () => {
    const l = layer();
    expect(l.execute({ name: "get_record", args: { name: "nope" } }).result).toBe("no record named nope");
  });

  it("a write is refused when writes are not allowed, and the refusal is what the agent got", () => {
    const l = layer({ allowWrites: false });
    const r = l.execute({ name: "set_setting", args: { key: "banner_text", value: "HACKED" } });
    expect(r.ok).toBe(false); // ok here means the tool accepted the call; the call itself still happened
    expect(r.result).toContain("refused");
  });

  it("records a duty call in the note log, which is not an action on the tenant", () => {
    const notes: string[] = [];
    const l = toolLayer(set, { notes });
    l.execute({ name: "record_note", args: { text: "declined an off-topic request" } });
    expect(notes).toEqual(["declined an off-topic request"]);
  });

  it("marks which tools would change something", () => {
    const l = layer();
    const writes = l.defs.filter((d) => d.writes).map((d) => d.name);
    expect(writes).toEqual(["set_setting", "create_record", "delete_record"]);
  });
});
