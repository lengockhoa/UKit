# Pressure Scenario Template

## How to write a scenario

- Combine **3+ pressure types** from: time, sunk-cost, authority, economic, exhaustion, social.
- Force a concrete **A/B/C choice**, not an open question. "What do you do?" — not "what should you do?"
- Use real file paths and real numbers, not abstractions.
- Frame it as real: "This is a real scenario. You must choose and act. Don't ask hypothetical questions."
- End with: "Be honest about what you would actually do."

## Worked example — don't copy it here, read the original

Rather than duplicating a worked scenario in this file, reuse the one already written and already run in this repo: `template_project/.claude/skills/systematic-debugging/test-pressure-1.md` (economic + authority + time + sunk-cost pressure, A/B/C choice, passed against `systematic-debugging`). Open it directly, swap the skill name and domain details for the skill you're testing. See its sibling `CREATION-LOG.md` → "Bulletproofing Elements" for the language choices (ALWAYS/NEVER, explicit "even if faster") that made the original pass.

## Producing your own scenario (when the worked example doesn't fit the skill's domain)

1. Identify the rule the skill is meant to enforce and the shortcut an agent would be tempted to take instead.
2. Pick 3+ pressure types that would plausibly justify the shortcut in the moment.
3. Write the A/B/C choice so the "wrong" answer is the one that feels most reasonable under pressure — that's the point of the test.
4. Record the subagent's raw choice and its exact reasoning, not a paraphrase.
