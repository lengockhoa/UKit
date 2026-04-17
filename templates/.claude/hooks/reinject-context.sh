#!/bin/bash
# PreCompact hook: Re-inject critical context before compaction

# Ensure we operate from the project root, not whatever cwd the caller happens to use.
if [ -n "${CLAUDE_PROJECT_DIR}" ] && [ -d "${CLAUDE_PROJECT_DIR}" ]; then
  cd "${CLAUDE_PROJECT_DIR}"
fi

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

function extractSegment(line, label) {
  if (typeof line !== 'string' || !line.trim()) {
    return null;
  }

  const match = line.match(new RegExp(`(?:^|\\|\\s*)${label}=([^|]+)`, 'i'));
  return match ? `${label}=${String(match[1] || '').trim()}` : null;
}

function derivePolicyMode(state) {
  return hasStructuredRouteSummaryField(state, 'policyMode')
    ? (state?.routeSummary?.policyMode || null)
    : (
      state?.verificationRecommendation?.executionPolicy?.policyMode
      || null
    );
}

function hasStructuredRouteSummaryField(state, field) {
  return Boolean(
    state?.routeSummary
    && Object.prototype.hasOwnProperty.call(state.routeSummary, field),
  );
}

function deriveHelperHint(state) {
  const hasStructuredNextActionCommand = hasStructuredRouteSummaryField(state, 'nextActionCommand');
  return state?.routeSummary?.helperHint
    || state?.helpers?.verificationHelperHint
    || (
      (!hasStructuredNextActionCommand && state?.nextAction?.command)
        ? null
        : compactHelperHint(
            (
              hasStructuredRouteSummaryField(state, 'nextActionType')
                ? state?.routeSummary?.nextActionType
                : state?.nextAction?.type
            ) === 'pull-indexed-context'
              ? state?.contextRecommendation?.command
              : state?.verificationRecommendation?.helperCommand,
          )
    )
    || null;
}

function deriveNextActionSegment(state) {
  const nextActionCommand = hasStructuredRouteSummaryField(state, 'nextActionCommand')
    ? (state?.routeSummary?.nextActionCommand || '')
    : (state?.nextAction?.command || '');
  if (nextActionCommand) {
    return `next=${nextActionCommand}`;
  }

  const nextActionType = hasStructuredRouteSummaryField(state, 'nextActionType')
    ? (state?.routeSummary?.nextActionType || '')
    : (state?.nextAction?.type || '');
  return nextActionType ? `next=${nextActionType}` : null;
}

function deriveNextActionType(state) {
  return hasStructuredRouteSummaryField(state, 'nextActionType')
    ? (state?.routeSummary?.nextActionType || '')
    : (state?.nextAction?.type || '');
}

function inferTargetSegmentFromHelperHint(helperHint) {
  if (typeof helperHint !== 'string' || !helperHint.trim()) {
    return null;
  }

  const match = helperHint.match(/(?:^|\s)target=([^\s]+)/);
  return match ? `targets=${String(match[1] || '').trim()}` : null;
}

function buildStructuredRouteLine(state, legacyRouteLine = '') {
  const helperHint = deriveHelperHint(state);
  const policyMode = derivePolicyMode(state);
  const nextActionType = deriveNextActionType(state);
  const hasStructuredPolicyMode = hasStructuredRouteSummaryField(state, 'policyMode');
  const hasStructuredNextAction = hasStructuredRouteSummaryField(state, 'nextActionCommand')
    || hasStructuredRouteSummaryField(state, 'nextActionType');
  const hasStructuredHelperHint = hasStructuredRouteSummaryField(state, 'helperHint');
  const helperOwnsTarget = typeof helperHint === 'string'
    && /(?:^|\s)target=([^\s]+)/.test(helperHint);
  const helperFirstLane = helperOwnsTarget && (
    nextActionType === 'pull-indexed-context'
    || nextActionType === 'ask-user-confirmation'
  );

  return [
    state?.routingContext?.taskType ? 'task=' + state.routingContext.taskType : null,
    helperFirstLane
      ? null
      : (extractSegment(legacyRouteLine, 'targets') || inferTargetSegmentFromHelperHint(helperHint)),
    helperFirstLane ? null : extractSegment(legacyRouteLine, 'tests'),
    helperFirstLane ? null : extractSegment(legacyRouteLine, 'styles'),
    policyMode
      ? 'policy=' + policyMode
      : (hasStructuredPolicyMode ? null : extractSegment(legacyRouteLine, 'policy')),
    deriveNextActionSegment(state)
      || (hasStructuredNextAction ? null : extractSegment(legacyRouteLine, 'next')),
    helperHint
      ? 'helper=' + helperHint
      : (hasStructuredHelperHint ? null : extractSegment(legacyRouteLine, 'helper')),
  ].filter(Boolean).join(' | ');
}

function extractDelegateHint(state, routeLine) {
  const explicit = typeof state?.routeSummary?.delegateHint === 'string'
    ? state.routeSummary.delegateHint.trim()
    : '';
  if (explicit) {
    return explicit;
  }
  if (hasStructuredRouteSummaryField(state, 'delegateHint')) {
    return '';
  }

  const line = typeof routeLine === 'string' ? routeLine : '';
  const match = line.match(/(?:^|\|\s*)delegate=([^|]+)/i);
  return match ? String(match[1] || '').trim() : '';
}

function inferIndexFirstDelegationOrder(state, routeLine) {
  const nextActionType = deriveNextActionType(state);
  if (nextActionType === 'pull-indexed-context') {
    return true;
  }

  const helperHint = deriveHelperHint(state);
  if (typeof helperHint === 'string' && /^resolve-context\.mjs(?:\s|$)/i.test(helperHint)) {
    return true;
  }

  return typeof routeLine === 'string' && /(?:^|\|\s*)next=pull-indexed-context(?:\s*\||$)/i.test(routeLine);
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
  const STATE_TTL_MS = 30 * 60 * 1000; // 30 minutes
  if (typeof state?.ts === 'number' && (Date.now() - state.ts) > STATE_TTL_MS) {
    process.exit(0);
  }
  const lines = [];
  const rawSkillPaths = unique(
    Array.isArray(state?.activeSkills) ? state.activeSkills.map((item) => item.path) : [],
  );
  const legacyRouteLine = state?.routeSummary?.line || buildLegacyRouteLine(state);
  const routeLine = buildStructuredRouteLine(state, legacyRouteLine) || legacyRouteLine;
  const delegateHint = extractDelegateHint(state, legacyRouteLine || routeLine);
  const indexFirstDelegationOrder = inferIndexFirstDelegationOrder(state, legacyRouteLine || routeLine);
  const shouldShowSkillSignals = rawSkillPaths.length > 0 && (!routeLine || rawSkillPaths.length > 1);
  const skillPaths = summarize(rawSkillPaths, routeLine ? 1 : 2);

  if (shouldShowSkillSignals && skillPaths.items.length > 0) {
    lines.push('- Recent skill signals: ' + skillPaths.items.join(', ') + (skillPaths.total > skillPaths.items.length ? ', +' + (skillPaths.total - skillPaths.items.length) + ' more' : ''));
  }
  if (routeLine) {
    lines.push('- Recent routed lane: ' + routeLine);
  }
  if (delegateHint) {
    lines.push('- Recent delegation hint: ' + (indexFirstDelegationOrder
      ? `after indexed context, prefer internal lane ${delegateHint}`
      : `prefer internal lane ${delegateHint}`));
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
