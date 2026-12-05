import { describe, it, expect } from 'vitest';
import { detectUiTask, isUiFile, isBackendFile } from '../../template_project/.claude/ukit/uiux/detect.mjs';

const d = (prompt, files = [], planText = '') => detectUiTask({ prompt, files, planText });

describe('detectUiTask prompts', () => {
  it.each([
    'add a dark mode toggle to the settings page',
    "users can't find the export button on mobile",
    'add an approval step to the agent run view',
    'make the dashboard responsive',
    'thêm nút xuất file vào màn hình báo cáo',
    'them nut xuat file o man hinh bao cao',
    'giao diện trang chủ nhìn xấu, làm đẹp lại',
    'bo cuc trang dang nhap bi vo tren dien thoai',
  ])('UI: %s', (p) => { const r = d(p); expect(r.isUi).toBe(true); expect(r.depth).not.toBe('none'); expect(r.backendOnly).toBe(false); });

  it.each([
    'add a migration for orders table',
    'fix the cron retry in worker.ts',
    'add a REST endpoint for invoices with a queue consumer',
    'optimize the sql index on users',
  ])('backend-only: %s', (p) => { const r = d(p); expect(r.isUi).toBe(false); expect(r.depth).toBe('none'); expect(r.backendOnly).toBe(true); });

  it('backend prompt with only backend files stays non-UI', () => {
    const r = d('refactor this', ['server/api/orders.ts', 'db/migrations/001.sql', 'Dockerfile']);
    expect(r.isUi).toBe(false); expect(r.backendOnly).toBe(true);
  });
  it('vague prompt with a UI file is UI by file evidence', () => {
    const r = d('please fix this', ['src/components/Table.vue']);
    expect(r.isUi).toBe(true); expect(r.reasons.join(' ')).toMatch(/ui files/); expect(r.interfaceTypes).toContain('table');
  });
  it('plan text can establish UI work', () => {
    expect(d('implement the plan', [], 'Add a new route, a Settings page component and a confirm modal').isUi).toBe(true);
  });
  it('mixed UI + backend is UI', () => {
    const r = d('add an endpoint and a settings page for it', ['server/api/settings.ts', 'src/pages/Settings.tsx']);
    expect(r.isUi).toBe(true); expect(r.reasons.join(' ')).toMatch(/mixed/);
  });
});

describe('depth, surface, types, concerns', () => {
  it('deep for redesign / professional / design-system migration', () => {
    expect(d('redesign the whole app').depth).toBe('deep');
    expect(d('make the app look professional').depth).toBe('deep');
    expect(d('design system migration to new tokens').depth).toBe('deep');
  });
  it('standard for a new screen', () => { expect(d('add a new billing page with a form').depth).toBe('standard'); });
  it('light for small tweaks', () => {
    expect(d('change the button color to blue').depth).toBe('light');
    expect(d('fix padding on the card label').depth).toBe('light');
  });
  it('surface: marketing vs product', () => {
    expect(d('redesign the landing page hero').surface).toBe('marketing');
    expect(d('add a filter to the admin table').surface).toBe('product');
  });
  it('interface types and concerns', () => {
    const r = d('chat assistant streaming view with keyboard accessibility and animation on mobile');
    expect(r.interfaceTypes).toEqual(expect.arrayContaining(['chat-ai', 'mobile']));
    expect(r.concerns).toEqual(expect.arrayContaining(['accessibility', 'interaction', 'responsive']));
  });
  it('non-UI result has empty arrays', () => { const r = d('add a migration'); expect(r.interfaceTypes).toEqual([]); expect(r.concerns).toEqual([]); });
});

describe('file classifiers', () => {
  it.each(['a/b.vue', 'x.svelte', 'x.tsx', 'x.astro', 'index.html', 'a.scss', 'tailwind.config.ts', 'x.stories.tsx', 'views/home.blade.php', 'a.hbs', 'a.erb', 'A.cshtml', 'a.razor',
    'ios/ui/HomeView.swift', 'app/src/ui/Home.kt', 'lib/widgets/card.dart', 'src/theme.ts', 'src/tokens.json', 'src/pages/index.ts'])('isUiFile %s', (f) => expect(isUiFile(f)).toBe(true));
  it.each(['server/api/users.ts', 'db/schema.sql', 'Dockerfile', 'service/billing.py', 'worker.ts', 'src/lib/math.ts'])('isUiFile false %s', (f) => expect(isUiFile(f)).toBe(false));
  it.each(['server/api/users.ts', 'db/schema.sql', 'Dockerfile', 'app/services/billing.py', 'worker.ts'])('isBackendFile %s', (f) => expect(isBackendFile(f)).toBe(true));
  it('windows paths', () => { expect(isUiFile('src\\components\\Card.tsx')).toBe(true); expect(isBackendFile('server\\api\\x.ts')).toBe(true); });
});
