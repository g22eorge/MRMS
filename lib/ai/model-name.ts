/**
 * The name Anthropic knows a model by. People copy what the model is called,
 * "Claude Haiku 5.5"; the service only answers to "claude-haiku-5-5" and
 * refused every question until it was put right (13 Dec 2026).
 */
export function modelId(name: string): string {
  return name.trim().toLowerCase().replace(/[\s._]+/g, "-");
}

/** Effort is refused by Haiku 4.5, Sonnet 4.5, Opus 4.1 and older; every later model takes it. */
export function supportsEffort(model: string): boolean {
  return !/haiku-4|sonnet-4-5|(sonnet|opus)-4(-[01]\b|-20\d|$)|claude-3/i.test(model);
}

/** Shaped like a Claude model's name: the family, then a version. */
export function isClaudeModel(id: string): boolean {
  return /^claude-[a-z0-9-]*\d[a-z0-9-]*$/.test(id);
}
