#!/bin/bash
# PreCompact hook: Re-inject critical context before compaction

# Check if context resolver is available
RESOLVER_HINT=""
if [ -f ".cache/index/analogs.json" ]; then
  RESOLVER_HINT='
- Context resolver available: node .claude/ukit/index/resolve-context.mjs "<intent>"
- Use analog retrieval for clone/follow-pattern tasks'
fi

DURAONE_HINT=""
if [ -f ".claude/skills/duraone/SKILL.md" ]; then
  DURAONE_HINT='
- DuraOne active: ALWAYS read .claude/skills/duraone/SKILL.md before coding'
fi

SKILL_ROUTER_HINT='
- Auto-activate matching project-local skills from prompt + tool/file signals; do not wait for the user to name the skill'

ROUTE_STATE_HINTS=""
if [ -f ".claude/ukit/skill-router-state.json" ]; then
  ROUTE_STATE_TMP="$(mktemp)"
  node >"$ROUTE_STATE_TMP" 2>/dev/null <<'NODE'
const fs = require('fs');

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function summarize(values, limit = 2) {
  const normalized = unique(values);
  return {
    items: normalized.slice(0, limit),
    total: normalized.length,
  };
}

function formatSegment(label, summary) {
  const items = summary?.items || [];
  if (items.length === 0) return null;
  const extraCount = Math.max((summary?.total || items.length) - items.length, 0);
  return label + '=' + items.join(',') + (extraCount > 0 ? ',+' + extraCount : '');
}

function stripShellQuotes(value) {
  return String(value || '').replace(/^['"]|['"]$/g, '');
}

function compactHelperHint(command) {
  if (typeof command !== 'string' || !command.trim()) return null;

  const normalized = command.trim().replace(/\s+/g, ' ');
  const scriptMatch = normalized.match(/^node\s+([^\s]+)(?:\s+(.*))?$/i);
  if (!scriptMatch) return normalized.length > 96 ? normalized.slice(0, 93) + '...' : normalized;

  const scriptName = scriptMatch[1].split('/').pop() || scriptMatch[1];
  const rest = scriptMatch[2] || '';
  const targetMatch = rest.match(/--target\s+("[^"]+"|'[^']+'|\S+)/);
  const typeMatch = rest.match(/--type\s+(\S+)/);
  const parts = [scriptName];
  if (targetMatch) parts.push('target=' + stripShellQuotes(targetMatch[1]));
  if (typeMatch) parts.push('type=' + typeMatch[1]);
  return parts.join(' ');
}

function buildLegacyRouteLine(state) {
  const preview = state?.contextRecommendation?.preview || {};
  const nextAction = state?.nextAction || null;
  const policyMode = state?.verificationRecommendation?.executionPolicy?.policyMode || null;
  const helperHint = nextAction?.command
    ? null
    : compactHelperHint(
        nextAction?.type === 'pull-indexed-context'
          ? state?.contextRecommendation?.command
          : state?.verificationRecommendation?.helperCommand,
      );

  return [
    state?.routingContext?.taskType ? 'task=' + state.routingContext.taskType : null,
    formatSegment('targets', summarize(preview.primaryTargets || [], 2)),
    formatSegment('tests', summarize(preview.relatedTests || [], 2)),
    formatSegment('styles', summarize(preview.styleFiles || [], 1)),
    policyMode ? 'policy=' + policyMode : null,
    nextAction?.command
      ? 'next=' + nextAction.command
      : nextAction?.type
        ? 'next=' + nextAction.type
        : null,
    helperHint ? 'helper=' + helperHint : null,
  ].filter(Boolean).join(' | ');
}

try {
  const state = JSON.parse(fs.readFileSync('.claude/ukit/skill-router-state.json', 'utf8'));
  const lines = [];
  const skillPaths = summarize(
    (Array.isArray(state?.routeSummary?.skillPaths) && state.routeSummary.skillPaths.length > 0)
      ? state.routeSummary.skillPaths
      : (Array.isArray(state?.activeSkills) ? state.activeSkills.map((item) => item.path) : []),
    2,
  );
  const routeLine = state?.routeSummary?.line || buildLegacyRouteLine(state);

  if (skillPaths.items.length > 0) {
    lines.push('- Recent skill signals: ' + skillPaths.items.join(', ') + (skillPaths.total > skillPaths.items.length ? ', +' + (skillPaths.total - skillPaths.items.length) + ' more' : ''));
  }
  if (routeLine) {
    lines.push('- Recent routed lane: ' + routeLine);
  }

  process.stdout.write(lines.join('\n'));
} catch {}
NODE
  ROUTE_STATE_HINTS="$(cat "$ROUTE_STATE_TMP")"
  rm -f "$ROUTE_STATE_TMP"
fi

ROUTE_STATE_BLOCK=""
if [ -n "$ROUTE_STATE_HINTS" ]; then
  ROUTE_STATE_BLOCK="
$ROUTE_STATE_HINTS"
fi

cat <<EOF
=== PROJECT CONTEXT (post-compaction) ===
- Trivial tasks (color, label, typo) → act directly, no doc reads
- Simple → read docs/MEMORY.md only, use context resolver for related files
- Non-trivial → read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md
- Read docs/WORKLOG.md only when continuing/debugging
- If low confidence or high-risk area, escalate analysis or ask 1 clarify question
- Use yarn. Reuse existing code. Run tests after code changes.
- Scope-based verification: match verify effort to change scope$SKILL_ROUTER_HINT$ROUTE_STATE_BLOCK$RESOLVER_HINT$DURAONE_HINT
- If broad verification gets blocked by a Claude hook, follow the routed targeted order or ask for explicit full-suite confirmation.
=== END ===
EOF

exit 0
