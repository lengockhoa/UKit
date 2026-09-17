# UKit 1.5.1 Release Notes

Date: 2026-05-25
Audience: public / GitHub release readers
Status: published
Release name: **Equal Standing**

## Headline

**UKit 1.5.1 brings OpenCode to the same level of smoothness and intelligence as Claude Code.** Same model, same codebase — now same experience regardless of which tool you use.

The workflow is still unchanged:

```bash
ukit install
```

---

## Why this release exists

OpenCode users reported two clear problems after installing UKit:

1. **Chậm (slow)** — constant permission interruptions for everyday commands like `echo`, `diff`, `jq`, `vitest`, `pnpm`, and more. Each one requires a manual approval.
2. **Không thông minh (not as smart)** — OpenCode didn't know to run the skill router before starting tasks, and AGENTS.md had incorrect claims about automatic skill loading.

The root cause: UKit was designed around Claude Code's hooks system, which automatically routes skills and auto-approves safe commands. OpenCode has no hook system — so every gap in the static permission list became an interruption, and skill routing never fired proactively.

1.5.1 closes both gaps.

---

## What is new in 1.5.1

### 1) Expanded OpenCode bash permissions — 20+ new `allow` entries

**Before:** OpenCode's static bash permission list was minimal. Any command not in the list → permission prompt → workflow interrupted.

**After:** Added comprehensive coverage for common development commands that previously required manual approval on every invocation:

- **Text processing**: `echo *`, `printf *`, `awk *`, `tr *`, `cut *`, `sort *`, `uniq *`, `diff *`, `jq *`, `xargs *`
- **File metadata**: `stat *`, `file *`, `which *`, `date *`, `basename *`, `dirname *`, `realpath *`
- **Safe file ops**: `mkdir *`, `touch *`, `cp *`
- **Test runners** (direct): `vitest *`, `jest *`
- **Package managers**: `pnpm test/lint/typecheck/build` and `bun test/lint/typecheck/build` full variants
- **Git read-only extras**: `git branch *`, `git stash list`, `git ls-files *`, `git tag *`
- **UKit runtime scripts**: `node .claude/ukit/runtime/*`

### 2) Fixed watcher ignore path bug — reduced unnecessary file watching

**Before:** The OpenCode watcher ignored `.claude/ukit/.ukit/**` — a path that does not exist. The actual UKit runtime storage at `.ukit/**` was being watched, causing OpenCode to reprocess file events every time UKit wrote to its cache or memory files.

**After:** Watcher correctly ignores `.ukit/**`. UKit's internal cache writes no longer trigger OpenCode's file watcher.

### 3) Fixed AGENTS.md — accurate skill loading instructions

**Before:** AGENTS.md claimed "OpenCode reads AGENTS.md plus the canonical `.claude/skills/` tree" — which is incorrect. OpenCode does not auto-load skill files.

**After:** AGENTS.md now accurately states that OpenCode reads AGENTS.md only at session start, and the model must explicitly read the triggered SKILL.md when a task matches. The incorrect claim has been replaced with accurate, actionable instructions.

### 4) New Session Start section in AGENTS.md

Added a dedicated **Session Start — OpenCode** section that tells the model exactly what to do at the beginning of every session:

1. Check `.claude/ukit/skill-router-state.json` for cached routing hints
2. Scan installed skills (directory listing only) to know what's available
3. Run `/ukit-route <task summary>` for every non-trivial task before writing code
4. Read the pointed SKILL.md before acting

This compensates for the missing `skill-router.sh` hook that Claude Code runs automatically on every prompt.

### 5) Improved build agent description

**Before:** `"UKit coding agent; keep internal helpers hidden, users only need ukit install."`

**After:** `"UKit build agent. Follow AGENTS.md. For every non-trivial task: run /ukit-route first, use index-first loop, activate matching skill, never claim done after read-only steps. Keep internal ukit-* helpers hidden; users only need ukit install."`

The description now serves as an actionable instruction for OpenCode's build agent, not just a label.

### 6) `ukit-small-task-maintainer` now uses `unic-lite`

**Before:** `model: inherit` — the small-task maintainer subagent always used the main session model.

**After:** `model: unic-lite` — internal orchestration decisions (task classification, compact decisions, queue maintenance) now route to the configured lightweight model pool, keeping the main model focused on product work.

---

## Files changed

| File | Change |
|------|--------|
| `opencode.json` | Expanded bash permissions, fixed watcher path, improved descriptions |
| `templates/adapter-presets/opencode/opencode.template.json` | Same changes for target project installs |
| `AGENTS.md` | Fixed skills section, added Session Start guidance, updated version header |
| `templates/AGENTS.md` | Same changes for target project installs |
| `CLAUDE.md` | Updated version header |
| `templates/CLAUDE.md` | Updated version header |
| `.claude/agents/ukit-small-task-maintainer.md` | Changed `model: inherit` → `model: unic-lite` |
| `templates/.claude/agents/ukit-small-task-maintainer.md` | Same |
| `package.json` | Version `1.5.0` → `1.5.1` |
| `src/core/runtimeConfig.js` | Default version `1.5.0` → `1.5.1` |
| `templates/ukit/storage/config.json` | Version `1.5.0` → `1.5.1` |
| `.ukit/storage/config.json` | Version `1.5.0` → `1.5.1` |

---

## Upgrade

```bash
ukit install
```

No manual steps. OpenCode users will immediately get the expanded permissions and corrected AGENTS.md on next install.
