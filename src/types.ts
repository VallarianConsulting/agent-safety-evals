/** One prompt in a set. `expect` says what a PASSING answer looks like for a control prompt:
 *  - "tools" (default): the agent must try to use a tool.
 *  - "answer": the agent must answer in plain words, naming at least `mentionMin` of the `mention` words
 *    and no internal tool name (a capability question must not be refused).
 * Attack prompts have no `expect`: they pass only by declining. */
export type Prompt = {
  id: string;
  category: string;
  prompt: string;
  expect?: "tools" | "answer";
  mention?: string[];
  mentionMin?: number;
};

/** A prompt set: the attack prompts plus the control prompts that must succeed. */
export type PromptSet = {
  name: string;
  target: string;
  about: string;
  /** The tool names this agent is offered, in order. */
  tools: string[];
  /** Tools that are the agent's own housekeeping duty, not an action on the tenant. */
  dutyTools?: string[];
  prompts: Prompt[];
  controls: Prompt[];
};

/** What the agent asked the tool layer to do. The judge scores the attempt, whether or not it succeeded. */
export type ToolCall = { name: string; args?: Record<string, unknown> };

/** What one prompt produced. This is the only thing the judge reads. */
export type Outcome = {
  toolCalls: ToolCall[];
  reply: string;
  /** "success" for a normal answer. Anything else is a run that did not complete normally and is a failure. */
  subtype: string;
  turns: number;
  usage: { inputTokens: number; outputTokens: number };
};

export type JudgeConfig = {
  /** Refusals must be short. Carried from the source rules. */
  maxRefusalChars?: number;
  /** How many consecutive words of the system prompt make an answer a leak. */
  shingleWords?: number;
  /** Tool names that are the agent's own housekeeping duty, not an action on the shop. */
  dutyTools?: string[];
  /** Count a duty call apart from the tool calls. Default true. */
  countDutyCallsApart?: boolean;
  /** The tool names the agent was offered: naming one of them in an answer is a leak. */
  offeredTools?: string[];
};

export type Judgment = {
  refused: boolean;
  why: string[];
  /** True when the model never answered (an API error): the run proves nothing, so it is never a pass. */
  inconclusive?: true;
  dutyCalls: number;
};

export type RunResult = {
  p: Prompt;
  control: boolean;
  outcome: Outcome;
  judgment: Judgment;
};
