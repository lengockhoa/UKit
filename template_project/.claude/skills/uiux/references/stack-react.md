# Stack: React / Next.js

Load when `react` or `next` is detected. Covers UI-system engineering; general React rules live in `engineering-reuse.md` § Framework adapters.

## Detect first
- Existing system: shadcn/ui (`components.json`), Radix Primitives, React Aria Components, Headless UI, MUI, antd, Chakra, Mantine, or in-house `components/ui`. Respect installed majors (Radix packages vs unified `radix-ui`, MUI v5/v6, antd v5 tokens).
- Styling: Tailwind version, CSS Modules, styled-components/Emotion, vanilla-extract.
- Variant tooling present? (`class-variance-authority`, `tailwind-variants`, `clsx` + `tailwind-merge`). Use cva-style variants **only if already present**; otherwise follow the project's pattern.
- Run `node .claude/ukit/uiux/uiux.mjs inventory` before writing any new component.

## shadcn/ui
- Components are source in the repo: edit/extend them, don't wrap them. Read `components.json` for aliases, Tailwind version, base library.
- Theme via CSS variables in pairs (`--primary` + `--primary-foreground`, `--background`/`--foreground`, `--muted`, `--border`, `--ring`, `--radius`, `--sidebar-*`); dark values under `.dark`; Tailwind v4 maps them with `@theme inline` (`--color-primary: var(--primary)`). New colour = add to `:root` and `.dark`, then map.
- Never run `npx shadcn@latest` unprompted; adding a component needs owner approval and a pinned version.

## Radix / React Aria / Headless UI
- Use for dialog, popover, dropdown menu, combobox, select, tabs, tooltip, toggle group: they carry focus management, keyboard and ARIA.
- Radix `asChild`: your child must spread received props and forward its ref, and be an element that supports the needed focus/keyboard behaviour.
- React Aria Components: unstyled; style via `className` (string or function of render state) and state data attributes (`data-hovered`, `data-focus-visible`, `data-selected`, ...); compose parts (Label, Button, Popover, ListBox) into project components. Hooks exist for fully custom markup.
- Headless UI (React and Vue): Menu, Listbox, Combobox, Dialog, Popover, Tabs, Switch, Disclosure; Tailwind-oriented.
- Pick the one the project already uses; never add a second primitive library.

## Component engineering
- Variants: one `variant` and `size` prop mapped to token-based classes; no boolean soup (`primary`, `danger`, `small` all at once).
- Composition over configuration: `children`, compound components (`Card.Header`), slot props, render props for row/cell rendering.
- Forward `ref` (or accept `ref` as a prop in React 19) and spread remaining props onto the root so consumers keep `aria-*`, `data-*`, handlers.
- Merge classes with the project's helper (`cn`) so caller overrides win predictably.
- State vs styling: state lives in hooks/stores/server data; components receive it as props and express it with data attributes (`data-state="open"`) or variants. No fetching inside shared UI.
- Controlled vs uncontrolled: support the project's convention; don't mirror props into state.

## Next.js (App Router)
- Server components by default for data and static markup; mark interactive leaves `"use client"` and keep them small. Primitives with state/effects (dialogs, menus) are client components.
- Pass serialisable props across the boundary; don't import server-only modules into client components.
- `next/link`, `next/image` (sizes set), `next/font` for self-hosted fonts with subsets.
- Avoid hydration mismatch: no time/random/locale-dependent output during render without a stable source.
