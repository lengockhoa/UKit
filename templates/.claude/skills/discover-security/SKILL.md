---
name: discover-security
description: Project-local security workflow for authentication, authorization, input validation, secrets, shell/file safety, database safety, and security review. Use for security-sensitive coding, audits, OWASP-style hardening, and risky data/auth changes.
---

# Security Workflow

## Overview

Security work should stay **project-local, evidence-first, and minimal-scope**.

This skill exists so a UKit-installed project can handle common security-sensitive work **without depending on external home-directory skills**.

## Use This Skill For

- auth / authorization changes
- secrets / credentials / tokens
- input validation / sanitization
- SQL injection / XSS / command injection risk
- file-system safety / path traversal / dangerous shell usage
- security review / hardening / audit
- risky migration / uninstall / destructive flows

## First Moves

1. **Treat the task as non-trivial by default**
2. Use **index-first context**
   - open primary target(s)
   - open related tests
   - open shared abstractions
3. If review/audit is requested, also read:
   - `.claude/skills/code-review/SKILL.md`

## Security Review Checklist

Check these areas in order:

### 1. Trust boundaries
- what input is user-controlled?
- what crosses API / DB / shell / filesystem boundaries?

### 2. Authorization
- is access checked in the right place?
- can a caller reach this path without required permission?

### 3. Input handling
- validate shape, type, and allowed values
- reject dangerous or ambiguous inputs early
- avoid “sanitize later” logic

### 4. Dangerous execution surfaces
- shell command construction
- SQL string concatenation
- path joins / traversal
- deletes / recursive writes / destructive mutations

### 5. Secrets and sensitive data
- no secrets in logs, docs, tests, or committed config
- no tokens/passwords echoed unnecessarily

### 6. Regression risk
- what existing safe behavior could this weaken?
- are related tests covering the dangerous path?

## UKit-Specific Guidance

When reviewing or changing UKit internals, pay special attention to:
- install/uninstall safety
- path traversal protection
- symlink handling
- manifest validation
- hook auto-allow logic
- index commands that execute shell or parse project files

## Pairing Guidance

- For **security review** → pair with `.claude/skills/code-review/SKILL.md`
- For **bug investigation** → pair with `.claude/skills/debugging-toolkit/SKILL.md`
- For **test coverage around a fix** → pair with `.claude/skills/testing-quality/SKILL.md`

## Rules

- prefer narrow, structural protections over ad-hoc patching
- fix unsafe behavior at the earliest boundary possible
- do not approve risky code without a concrete failure model
- if a change increases destructive power, require stronger evidence and verification
