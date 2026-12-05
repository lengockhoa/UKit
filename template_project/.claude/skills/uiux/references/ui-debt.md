# UI debt

Find, interpret and reduce UI debt without turning a task into a rewrite.

## Signals
- Duplicate components doing the same job (two modals, three buttons, parallel tables).
- Duplicate style blocks; repeated arbitrary values (`p-[13px]`, `#3b82f6`, `margin: 7px`) instead of tokens.
- Token drift: near-identical colours/spacings; a second palette; literal values matching a token.
- Inconsistent type sizes, control heights, radii or variants for the same role.
- Unused selectors, components, props, icons, assets.
- High specificity, `!important` chains, ID selectors, deep descendant selectors.
- Repeated theme overrides of library internals instead of using its theme API.
- Unnecessary dependencies (two icon sets, two date pickers, a UI library used for one component).
- Repeated page layouts implemented by copy-paste instead of a shared pattern.
- CSS/JS bundle growth with no feature growth.

## Gather evidence
- `node .claude/ukit/uiux/uiux.mjs inventory` — existing components, variants, token files, layout primitives. Run before creating any component.
- `node .claude/ukit/uiux/uiux.mjs debt [--files a,b]` — static debt signals (duplicates, arbitrary values, token drift, specificity). Use `--files <touched>` before calling a UI change done.
- The project's own lint: Stylelint rules already configured (e.g. `color-no-hex`, `selector-max-specificity`, `declaration-no-important`, `no-duplicate-selectors`, `declaration-block-no-duplicate-properties`), ESLint plugins for the framework, type-check.
- Coverage: browser CSS/JS coverage (DevTools or Playwright) across several routes and states; the bundler's analyser for size.
- Search: grep for the literal and for similarly named components before asserting duplication.

## Interpretation
- Static findings are leads, not verdicts. Confirm each by opening the code: a "duplicate" may differ in behaviour; an "unused" class may be built dynamically (`` `btn-${variant}` ``), set from data or the CMS, or used by a third party.
- Never delete CSS on one coverage run. Unused-in-one-run ≠ unused. Cover dynamic routes, states (error, empty, loading, permission), themes (light/dark/high-contrast), breakpoints, print, feature flags and rarely used admin screens before removing.
- Prefer deleting what **your change** orphaned (certain) over what a tool flags (probable).
- A literal that matches no token may be a missing token, not a mistake: add it to the token file if it's part of the language, otherwise snap to the nearest token and note the visual delta.

## Scope rules
- **In scope, just do it**: debt inside the files and components the task touches — swap literals for tokens, merge duplicate local styles, remove what the change orphaned, use an existing component instead of a local copy.
- **Consequential shared change** (a shared component's API, a token value, a global style, a dependency removal, a migration across many callers): stop and give the owner a plain yes/no with the benefit, the blast radius (callers count), the risk and the verification plan. Proceed only on yes; otherwise note it in `docs/STATUS.md` or the report.
- Never silently expand a task into a whole-project refactor. Record larger findings as follow-ups with evidence.
- Migrations follow `design-system.md` § Deliberate migration (move all callers, then delete legacy).

## Measure when proposing architecture change
- Before/after CSS and JS size (gzip/brotli) from the production build, number of duplicate components/rules removed, count of literal values replaced by tokens, lint warnings delta.
- Include render-level evidence (before/after captures) for anything visual. No numbers you did not measure.

## Report
List: signals found (with paths), what was fixed in scope, what was deferred and why, measurements, and anything unverified (e.g. "dynamic class usage not checked for X").
