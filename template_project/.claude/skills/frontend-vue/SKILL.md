---
name: frontend-vue
description: Vue 2 / Nuxt frontend skill pack for UKit projects. Options API, Bootstrap 5 + Ant Design Vue, predefined components (Control*, Grid*, Popup*), composables (request, session, translation, utils). Use when creating or editing a Vue/Nuxt page, component, form, or grid; always reuse existing components before creating new ones.
triggers:
  - vue
  - nuxt
  - vue component
  - vue form
  - vue page
  - control input
  - control button
  - control dropdown
  - ag grid
  - ant design
  - frontend component
  - form page
  - data table
  - popup modal
  - file upload
---

Enabled: false

# Vue.js & Nuxt.js Skill Pack

Vue 2 Options API / Nuxt. Bootstrap 5 + Ant Design Vue. Separate backend via `composables/`.

Visual design, layout, UX and browser verification go through the `uiux` skill (`.claude/skills/uiux/SKILL.md`). This pack covers Vue/Nuxt engineering conventions and component reuse.

## Reference Files

For full examples, read these files when needed (don't load unless working on that pattern):
- `reference/form-example.vue` - Form with inputs, dropdowns, dates, buttons
- `reference/grid-example.vue` - Data grid with AG Grid and filters
- `reference/popup-example.vue` - Popup/modal usage
- `reference/composables-example.vue` - Composables usage

## Predefined Components (MUST USE)

Always use these before creating new components. Read the actual `.vue` file for props/events.

```
Control/Input.vue          - Text, password, search, textarea, number
Control/Datetime.vue       - Date/time picker
Control/Dropdownlist.vue   - Select dropdown (single/multiple)
Control/Button.vue         - Button with loading state
Control/Checkbox.vue       - Checkbox
Control/CheckButton.vue    - Check button toggle
Control/Label.vue          - Form label
Control/Box.vue            - Container box
Control/ButtonBar.vue      - Button group
Control/ButtonFloat.vue    - Floating action button
Control/Tag.vue            - Tag/badge
Control/Upload.vue         - File upload
Control/Master/BoxColumn.vue - Column box layout
Control/Popup/Info.vue     - Info popup
Control/Popup/ModalInfo.vue - Large modal
Control/Popup/Confirm.vue  - Confirmation dialog
Control/Popup/Reject.vue   - Rejection dialog with reason
ControlMobile/Dropdownlist.vue - Mobile dropdown
ControlMobile/PagingBar.vue    - Mobile pagination
ControlMobile/UploadImage.vue  - Mobile image upload
Grid/AG.vue                - AG Grid (RECOMMENDED for tables)
Grid/AntTable.vue          - Ant Design Table
Grid/HtmlTable.vue         - Simple HTML table
Panel/FormView.vue         - Form view wrapper
Partial/Header.vue         - Page header
Partial/Footer.vue         - Page footer
Partial/Sidebar.vue        - Sidebar navigation
```

**Quick usage:**
```vue
<ControlInput v-model="form.name" name="Name" :required="true" />
<ControlDatetime v-model="form.date" name="Date" :required="true" />
<ControlDropdownlist v-model="form.status" name="Status" :list="status_list" />
<ControlButton type="primary" name="Save" @onClick="onSave" />
<ControlPopupConfirm :visible="show_confirm" :title="t('Confirm')" :message="t('Are you sure?')" @onClose="onClose" @onConfirm="onConfirm" />
<GridAG id="my_grid" :columns="columns" :rows="rows" :can_add="true" :can_edit="true" :table="table_name" @onClickDetail="onClickDetail" @reloadData="get_data" />
```

No matching component? **Ask the user** before creating new ones.

## Predefined Composables (auto-imported in Nuxt)

Read the actual file in `composables/` for full API. Key functions:

**utils.js:** `check_is_null_or_blank(val)`, `check_is_zero(val)`, `dayjs(date)`, `formatDate(date, type)`, `formatNumber(num, sep, dec)`, `convertToDropdownValue(list, val_col, label_col)`, `convertListToObject(list, key, val)`, `go_to_page(page, query)`, `go_back(fallback)`, `show_message(type, content)`, `bodautiengviet(str)`, `sleep(ms)`

**useRequest.js:** `request(url, data, method)`, `requestForm(url, data)`, `requestLogin(data)`

**useSession.js:** `getSession(key)`, `setSession(key, value)`, `clearSession()`

**useTranslation.js:** `t(str)`, `translate(page)`

**state.js:** `state` (global reactive), `get_schema()`, `baseurl()`, `menu()`

## Core Rules

1. **Vue 2 Options API only.** Order: `computed` → `data()` → `methods` → `mounted` → `watch`
2. **CSS: NEVER use `<style scoped>`.** Use `assets/main.css` (preferred) or global `<style>`.
3. **Bootstrap 5** for layout. **Ant Design Vue** for complex components. Both pre-installed.
4. **All API calls** via `request()` from composables. Never use direct `fetch()`/`axios`.
5. **Always include `schema: get_schema()`** in API payloads.
6. **Reuse existing code** before creating new files. Ask user before creating components.

## API Pattern

```javascript
async get_data() {
  let conditions = { "(>=)date": this.from_date, "(<=)date": this.to_date };
  let data = { schema: get_schema(), table: "v_table", conditions: JSON.stringify(conditions), order_by: ["date desc"] };
  this.rows = await request("/select", data, "get");
}
```

**Condition operators:** no bracket = equals, `(>)`, `(<)`, `(>=)`, `(<=)`, `(like)` = SQL LIKE, `(in)` = SQL IN

## Folder Structure

```
pages/        - App pages (auto-routing)
components/   - Reusable components (auto-imported)
composables/  - Utility functions (auto-imported)
layouts/      - Page layouts
middleware/   - Route middleware
plugins/      - Vue plugins
assets/       - CSS, images, fonts
```
