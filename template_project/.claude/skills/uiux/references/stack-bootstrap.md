# Stack: Bootstrap 5

Load when `bootstrap` is detected (package, Sass imports, CDN link, `data-bs-*` markup). Check the version: 5.3+ has colour modes and wider CSS variables; v4 differs (jQuery, no utility API).

## Use what Bootstrap gives
- Components first: buttons, forms, input groups, tables, cards, modals, dropdowns, navs, offcanvas, toasts, alerts, badges, pagination, spinners/placeholders. Don't recreate them in custom CSS.
- Variants via classes (`btn-primary`, `btn-outline-secondary`, `table-sm`, `form-control-sm`), sizing via `-sm`/`-lg`, layout via the grid (`row`, `col-*`, `g-*`) and utilities (`d-flex`, `gap-*`, `p-*`, `text-body-secondary`).
- Spacing/colour utilities over custom one-off classes; custom class only for a recurring block.

## Customise through Sass, in order
1. A project entry file (e.g. `scss/custom.scss`). **Never edit `node_modules/bootstrap`**.
2. Import `functions` → set overrides (`$primary`, `$border-radius`, `$font-family-sans-serif`, `$spacer`, `$enable-*` flags) **before** `variables` (Bootstrap uses `!default`).
3. Import `variables`, `variables-dark`; adjust maps (`map-merge` to add, `map-remove` to drop) before `maps`. Keep required keys (`primary`, `success`, `danger`, ...).
4. Import `maps`, `mixins`, `root`, then only the components you use, then `utilities`.
5. Customise the `$utilities` map (add groups, set `responsive`, `state`, `css-var`, `print`, `rtl`, or remove with `map-remove` / `null`), then import `utilities/api` last.
- Use mixins (`media-breakpoint-up()`, `button-variant()`, `color-mode()`) to build project blocks consistent with Bootstrap.
- Utilities are `!important` by default; set `$enable-important-utilities: false` only with intent.

## CSS-only projects (CDN / compiled CSS)
- Theme with CSS variables (`--bs-body-bg`, `--bs-body-color`, `--bs-border-color`, `--bs-link-color`, component vars like `--bs-btn-*`) on `:root` or a scoped selector, loaded after Bootstrap.
- Don't override with high-specificity selectors or `!important`.

## Colour modes (5.3+)
- `data-bs-theme="light|dark"` on `<html>` for global, on a subtree for local (a dark navbar in a light page).
- `$color-mode-type: media-query` switches generation to `prefers-color-scheme` (no per-subtree switching).
- Custom mode: a new `data-bs-theme` value that overrides `--bs-*` variables.
- No built-in toggler: store the choice, follow `prefers-color-scheme` when "auto", set the attribute early to avoid a flash.

## Avoid
- Parallel custom grid, button or modal systems; copying Bootstrap's compiled CSS into the repo; overriding `.btn` globally from a feature file; mixing Tailwind into a Bootstrap app without owner approval; jQuery plugins in a 5.x app (use Bootstrap's vanilla JS or the framework wrapper the project uses, e.g. react-bootstrap, bootstrap-vue-next).
- Preserve `data-bs-*` attributes and ARIA when restyling interactive components.
