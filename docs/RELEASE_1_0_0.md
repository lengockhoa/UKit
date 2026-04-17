# UKit 1.0.0 Release Overview

## Release position

UKit 1.0.0 is the first release intended to behave like a real production package, not just a repo-green prototype.

The product contract is unchanged:

> teammates remember only `ukit install`, then work in natural language.

Everything else should be absorbed by the installed workspace:
- source-code indexing
- hidden skill activation
- routing
- scoped verification
- selective internal delegation when it is actually cheaper/faster

## What defines 1.0.0

### 1) One-command human UX

- First-time workspace setup in a project → `ukit install`
- Refresh/update the installed workspace in a project → `ukit install`
- No skill-name memorization
- No slash-command memorization
- No adapter-specific onboarding burden for normal contributors

### 2) Index-first execution model

Real code work should localize through the source-code index before widening reads:
- primary targets
- related tests
- shared abstractions
- analog/reference files

This is the core speed/token-efficiency mechanism in UKit.

### 3) Hidden specialization

High-value specialist lanes stay mostly invisible to end users and activate from prompt + file/tool evidence:
- Docker packaging
- DuraOne
- docs quality
- testing/debugging/research/security

### 4) Publishable artifact confidence

The 1.0.0 release bar includes:
- full repo test suite passing
- packed npm artifact smoke passing
- `npm publish --dry-run` passing
- no known install/index/routing blocker
- no stale legacy delegation docs left on the main release surface

## Important non-goals

- UKit 1.0.0 is **not** a legacy delegation-stack product.
- UKit 1.0.0 is **not** trying to make users learn more commands.
- UKit 1.0.0 is **not** optimizing for artificially low token usage at the cost of quality; it optimizes for **no waste**.

## Maintainer reminder

If a future improvement requires retraining the whole team on extra commands, the change is probably fighting the product instead of improving it.
