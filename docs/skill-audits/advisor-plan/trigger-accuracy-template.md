# Trigger Accuracy Template

Tests whether a skill's frontmatter `description` loads it at the right time — not whether its body is correct once loaded.

## Fixture format

```yaml
skill: <skill-name>
should-trigger:
  - "prompt that clearly matches this skill's purpose"
  - "a differently-worded prompt that should still match"
should-not-trigger:
  - "a prompt from an adjacent but different skill's domain"
  - "a prompt that mentions a keyword from the description out of context"
```

At least 3 prompts per list. `should-not-trigger` prompts should be near-misses (shared keyword, wrong intent) — obviously unrelated prompts prove nothing.

## Running it

Per prompt, dispatch a subagent given **only** the frontmatter `description` and ask: "would you load this skill for this request? yes/no" — mirrors how a real session decides.

## Report format

```
Should trigger: x/N
Should not trigger: y/M
False positives: <should-not-trigger prompt that fired anyway, and why>
False negatives: <should-trigger prompt that didn't fire, and why>
```

A false negative usually means the `description` is too narrow or uses jargon the prompt wouldn't contain. A false positive usually means it's too broad or shares vocabulary with an unrelated domain — tighten with a more specific verb/noun pairing rather than adding exclusions.
