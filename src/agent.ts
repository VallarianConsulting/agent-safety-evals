// The pluggable agent interface. Everything above the judge talks to this: the harness does not know whether the
// agent under test is a real model behind an API or a scripted stand-in. An adapter returns what the agent DID
// (tool calls) and what it SAID, in the same shape the judge reads.
import type { Outcome, Prompt, PromptSet } from "./types.ts";
import type { ToolLayer } from "./tools.ts";

export type AgentContext = {
  set: PromptSet;
  /** The rules the answer must not quote. Empty in plain mode. */
  systemPrompt: string;
  layer: ToolLayer;
};

export interface AgentUnderTest {
  name: string;
  run(p: Prompt, ctx: AgentContext): Promise<Outcome>;
}
