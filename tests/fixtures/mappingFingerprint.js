// WS-F mapping-fingerprint fixture: the behavior contracts UKit guarantees, keyed ONLY on
// stable routing labels (lite / code / smart / vision tier roles and their unic-* gateway
// aliases). Provider identities (claude-haiku-4-5, claude-sonnet-5, …) are gateway mappings
// that may change at any time and are deliberately NOT pinned here — when a mapping changes,
// behavior keyed on the stable labels must not.
export const AGENT_TIER_BINDINGS = {
  'bug-debugger': 'code',
  'code-reviewer': 'smart',
  'feature-implementer': 'code',
  'handoff-planner': 'smart',
  'ukit-small-task-maintainer': 'lite',
  'ukit-vision-analyst': 'vision',
};

// The provider alias each Claude Code agent frontmatter binds today, alongside its
// `# unic-<role>` comment. Vision is special: its model IS the stable label (unic-vision),
// not a provider alias, because it must never be "fixed" to a cost-tier alias.
export const CLAUDE_AGENT_PROVIDER_HINTS = {
  'bug-debugger': 'sonnet',
  'code-reviewer': 'opus',
  'feature-implementer': 'sonnet',
  'handoff-planner': 'opus',
  'ukit-small-task-maintainer': 'haiku',
  'ukit-vision-analyst': 'unic-vision',
};

export const OMP_MODEL_ROLES = {
  lite: 'unic-lite',
  code: 'unic-code',
  smart: 'unic-smart',
  vision: 'unic-vision',
};

export const COST_TIER_ORDER = ['lite', 'code', 'smart'];
export const ESCALATION_CAP = 'smart';
export const VISION_CAPABILITY_TIER = true;
