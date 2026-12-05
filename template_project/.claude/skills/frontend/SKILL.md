---
name: frontend
description: Generic frontend implementation standards for UI and UX work. Use when building or changing UI components, pages, styling, forms, or client-side state in a non-Vue stack.
enabledByDefault: false
---

# Frontend Skill Pack

Enabled: false

Use for UI components, state management, rendering, accessibility, and frontend performance.

Visual design, layout, UX and browser verification go through the `uiux` skill (`.claude/skills/uiux/SKILL.md`). This pack covers engineering standards only.

## Component Standards
- One component per file. Keep under 200 lines.
- PascalCase names. `handle{Event}` for handlers. `is`/`has` for booleans.
- Explicit prop types with defaults. State close to usage. Never mutate directly.

## Key Rules
- `key` props on lists (stable IDs, not index). Guard null renders.
- Validate forms on submit + blur. Disable submit during async. Preserve data on failure.
- Keyboard-accessible interactives. `alt` on images. `<label>` on inputs. Semantic HTML.
- Debounce search inputs. Virtualize long lists. Loading/skeleton states.

## Anti-Patterns
- Direct DOM manipulation alongside framework. Storing derived state.
- Fetching in deeply nested components. Swallowing errors. CSS `!important`.
