import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileMode, writeFileAtomic } from './fileOps.js';
import { RETIRED_UKIT_HOOK_SCRIPTS } from './diffPlan.js';

// The completion-blocking Stop gate (completion-gate.sh -> stop-coordinator.mjs) is RESTORED (v3.9 semantics),
// so completion-gate.sh registrations are kept everywhere. Only task-watchdog.sh stays retired on Stop-family
// events: the coordinator evaluates the watchdog budget itself, a second Stop registration would double-block.
// `.claude/settings.json` is migrated by the
// template merge (diffPlan.mergeHooks). This pass covers the settings scopes UKit does not own as a
// template — `.claude/settings.local.json` and the user-global `~/.claude/settings.json` — where an
// older install or a hand copy may still register UKit's retired Stop hooks.
//
// Provenance rule: an entry is removed only when its command references a retired UKit script by
// path under `.claude/hooks/` (task-watchdog.sh on Stop-family events). Any other hook in the same
// group — user, third-party or UKit-current — is kept untouched; malformed files are never rewritten.
// A restore copy is written as `<file>.ukit-v4-backup` (not a settings name, so hosts never load it).
// Idempotent: a second run finds nothing and writes nothing.

const refFor = (names) => new RegExp(`\\.claude[\\\\/]hooks[\\\\/](?:${names.map((n) => n.replace(/[.]/g, '\\.')).join('|')})(?=["'\\s:]|$)`);
// task-watchdog.sh stays a live PostToolUse step, so only its registrations on Stop-family events are retired.
const RETIRED_ON_STOP = refFor(RETIRED_UKIT_HOOK_SCRIPTS);
export const STOP_FAMILY_EVENTS = Object.freeze(['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle']);

export function isRetiredUkitStopHook(hook, event = 'Stop') {
  if (typeof hook?.command !== 'string') return false;
  return STOP_FAMILY_EVENTS.includes(event) && RETIRED_ON_STOP.test(hook.command);
}

/** Mutates `settings`; returns [{ event, matcher, command }] of removed entries. */
export function stripRetiredStopHooks(settings) {
  const removed = [];
  const events = settings?.hooks;
  if (!events || typeof events !== 'object' || Array.isArray(events)) return removed;
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups)) continue;
    const keptGroups = [];
    for (const group of groups) {
      if (!group || typeof group !== 'object' || !Array.isArray(group.hooks)) { keptGroups.push(group); continue; }
      const kept = group.hooks.filter((hook) => {
        if (!isRetiredUkitStopHook(hook, event)) return true;
        removed.push({ event, matcher: group.matcher ?? '', command: hook.command });
        return false;
      });
      if (kept.length === 0 && group.hooks.length > 0) continue;
      keptGroups.push(kept.length === group.hooks.length ? group : { ...group, hooks: kept });
    }
    if (keptGroups.length) events[event] = keptGroups;
    else delete events[event];
  }
  return removed;
}

export async function retireLegacyStopHooks({ projectRoot, homeDir = os.homedir(), includeGlobal = true } = {}) {
  const candidates = [path.join(projectRoot, '.claude', 'settings.local.json')];
  if (includeGlobal) candidates.push(path.join(homeDir, '.claude', 'settings.json'));
  const removals = [];
  const files = [];
  for (const settingsPath of candidates) {
    let raw;
    try { raw = await fs.readFile(settingsPath, 'utf8'); } catch { continue; }
    let settings;
    try { settings = JSON.parse(raw.replace(/^﻿/, '')); } catch { continue; }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) continue;
    const found = stripRetiredStopHooks(settings);
    if (!found.length) continue;
    // Same mode as the original: a settings file holding a token must not be copied world-readable.
    await writeFileAtomic(`${settingsPath}.ukit-v4-backup`, raw, { mode: await fileMode(settingsPath) });
    const stat = await fs.lstat(settingsPath);
    const writePath = stat.isSymbolicLink() ? await fs.realpath(settingsPath) : settingsPath;
    // Only the retired entries go: the owner's BOM and newline style stay as they were.
    const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    await writeFileAtomic(writePath, `${bom}${JSON.stringify(settings, null, 2).replace(/\n/g, eol)}${eol}`);
    files.push(settingsPath);
    removals.push(...found.map((entry) => ({ ...entry, settingsPath })));
  }
  return { removals, files };
}

export function formatStopRetirementReport({ removals, files }) {
  if (!removals?.length) return [];
  const lines = [`Removed ${removals.length} retired UKit Stop hook registration(s) (duplicate task-watchdog Stop entries; completion-gate.sh keeps the single Stop gate).`];
  for (const r of removals) lines.push(`  - ${r.event} in ${r.settingsPath}`);
  lines.push(`Backup: ${files.map((f) => `${f}.ukit-v4-backup`).join(', ')}`);
  return lines;
}
