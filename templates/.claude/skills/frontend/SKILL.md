# Frontend Skill Pack

Enabled: {{stack.frontend}}

Use for UI components, state management, rendering behavior, accessibility, interaction bugs, and frontend performance.

## When to Activate

- Creating or modifying UI components
- Debugging rendering, state, or interaction issues
- Reviewing frontend code for quality and accessibility
- Optimizing bundle size, load time, or rendering performance
- Implementing forms, validation, or user input handling

## Component Standards

### Structure
- One component per file — name file to match component
- Keep components under 200 lines; extract sub-components when exceeded
- Separate concerns: presentation, state logic, and data fetching
- Co-locate tests, styles, and types with their component when project convention supports it

### Naming
- Components: `PascalCase` (`UserProfile`, `OrderList`)
- Event handlers: `handle{Event}` (`handleClick`, `handleSubmit`)
- Boolean props/state: `is`/`has`/`should` prefix (`isLoading`, `hasError`)
- Constants: `UPPER_SNAKE_CASE` (`MAX_RETRIES`, `DEFAULT_PAGE_SIZE`)

### Props & State
- Define explicit prop types/interfaces — no `any` types
- Use default values for optional props
- Keep state as close to where it's used as possible
- Derive values instead of duplicating state (`fullName` from `first` + `last`)
- Never mutate state directly — use immutable update patterns

## Rendering Rules

- Always provide `key` props on list-rendered elements — use stable IDs, not array index
- Guard against `null`/`undefined` renders with conditional checks
- Avoid inline object/array/function creation in render paths (causes unnecessary re-renders)
- Memoize expensive computations and callbacks where profiling shows benefit
- Lazy-load heavy components and routes

## Forms & Validation

- Validate on submit and on blur, not on every keystroke (unless UX requires it)
- Show validation errors inline, adjacent to the field
- Disable submit button during async submission — show loading state
- Preserve form data on validation failure
- Sanitize and trim all text inputs before submission

## Accessibility (a11y)

### Mandatory
- All interactive elements must be keyboard-accessible
- Images require meaningful `alt` text (or `alt=""` for decorative)
- Form inputs must have associated `<label>` elements
- Use semantic HTML elements (`<button>`, `<nav>`, `<main>`) over generic `<div>`
- Color must not be the only means of conveying information
- Focus management: return focus to trigger element when modals/dialogs close

### ARIA
- Only use ARIA when native HTML semantics are insufficient
- Never use `aria-label` on elements that already have visible text
- Announce dynamic content changes with `aria-live` regions

## Error Handling

- Show user-friendly error messages — never expose stack traces or raw API errors
- Provide retry actions for transient failures (network, timeout)
- Use error boundaries to catch rendering crashes
- Log errors to monitoring service, not just console

## Performance Patterns

- Debounce search/filter inputs (300ms typical)
- Virtualize long lists (> 100 items)
- Use `loading` and `skeleton` states — avoid layout shift
- Optimize images: appropriate format, lazy loading, responsive sizes
- Audit bundle size — avoid importing entire libraries for single utilities

## Anti-Patterns to Reject

- Direct DOM manipulation alongside framework rendering
- Storing derived state that could be computed
- Fetching data in deeply nested components (lift to parent or use data layer)
- Swallowing errors silently (`catch(e) {}`)
- Hardcoded strings — use constants or i18n keys
- CSS `!important` overrides (indicates specificity problem)

## Review Checklist

Before approving frontend changes, verify:
- [ ] Component renders correctly with missing/empty/error data
- [ ] Interactive elements are keyboard-accessible
- [ ] Loading, empty, and error states are handled
- [ ] No console errors or warnings in normal flow
- [ ] Form validation covers required fields and edge cases
- [ ] No unnecessary re-renders on state changes
- [ ] Styles don't break at common viewport widths
