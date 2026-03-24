#!/bin/bash
# SessionStart hook: prune stale Bash auto-allow rules from settings.local.json.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SETTINGS_LOCAL="$PROJECT_ROOT/.claude/settings.local.json"
USAGE_FILE="$PROJECT_ROOT/.claude/ukit/permission-usage.json"
AUDIT_FILE="$PROJECT_ROOT/.claude/ukit/permission-audit.log"
TTL_DAYS="${CLAUDE_AUTO_ALLOW_TTL_DAYS:-30}"

if [ ! -f "$SETTINGS_LOCAL" ] || [ ! -f "$USAGE_FILE" ]; then
  exit 0
fi

NOW_UTC=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

node -e '
const fs = require("fs");

const settingsPath = process.argv[1];
const usagePath = process.argv[2];
const auditPath = process.argv[3];
const ttlDays = Math.max(1, Number(process.argv[4]) || 30);
const nowUtc = process.argv[5];
const cutoff = Date.now() - ttlDays * 24 * 60 * 60 * 1000;

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function appendAudit(event, payload) {
  fs.appendFileSync(auditPath, JSON.stringify({ ts: nowUtc, event, ...payload }) + "\n");
}

const settings = readJson(settingsPath);
const usage = readJson(usagePath);
if (!settings || !usage) process.exit(0);
if (!settings.permissions || typeof settings.permissions !== "object") process.exit(0);
if (!Array.isArray(settings.permissions.allow)) process.exit(0);
if (!usage.managedRules || typeof usage.managedRules !== "object") process.exit(0);

const allow = settings.permissions.allow;
let changedSettings = false;
let prunedCount = 0;

for (const [rule, meta] of Object.entries(usage.managedRules)) {
  const lastSeen = Date.parse(meta?.lastSeen || "");
  if (!Number.isFinite(lastSeen) || lastSeen >= cutoff) continue;

  const idx = allow.indexOf(rule);
  if (idx !== -1) {
    allow.splice(idx, 1);
    changedSettings = true;
  }
  delete usage.managedRules[rule];
  prunedCount += 1;
  appendAudit("auto_prune_ttl", { rule, ttlDays });
}

usage.lastPruneAt = nowUtc;

if (changedSettings) {
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
}
fs.writeFileSync(usagePath, JSON.stringify(usage, null, 2) + "\n");

if (prunedCount > 0) {
  appendAudit("auto_prune_summary", { prunedCount, ttlDays });
}
' "$SETTINGS_LOCAL" "$USAGE_FILE" "$AUDIT_FILE" "$TTL_DAYS" "$NOW_UTC" >/dev/null 2>&1 || true

exit 0
