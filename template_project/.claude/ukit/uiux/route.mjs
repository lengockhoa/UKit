// route.mjs — picks one primary design approach + bounded supporting modules, with an explicit precedence ladder.
// Module ids map to .claude/skills/uiux/references/<id>.md.
import fs from 'node:fs';

export const PRECEDENCE = [
  '1. owner requirements + safety/authorization',
  '2. product requirements/workflows',
  '3. accessibility/usability/functional correctness',
  '4. established project design system & brand',
  '5. task-specific design direction',
  '6. supporting upstream guidance',
  '7. generic aesthetic defaults',
];
export const PRIMARY_IDS = ['product-ui', 'art-direction', 'design-system'];
export const SUPPORT_IDS = ['interaction-motion', 'accessibility', 'web-interface-guidelines', 'critique-polish', 'engineering-reuse', 'ai-chat-patterns', 'data-dense-patterns', 'verification'];
export const OPTIONAL_IDS = ['design-research', 'color', 'design-references', 'css-architecture', 'tokens-theming', 'typography-density', 'layout-patterns', 'visual-craft', 'ui-debt'];
export const STACK_IDS = ['stack-vue-nuxt', 'stack-react', 'stack-bootstrap'];
export const DEFAULT_SUPPORT_CAP = 2;
export const refPath = (id) => `.claude/skills/uiux/references/${id}.md`;

const has = (a, x) => Array.isArray(a) && a.includes(x);
const THEME_RE = /\b(dark[- ]?mode|light[- ]?mode|theme|theming|tokens?|colou?rs?|palette|brand)\b/i;
const CSS_RE = /\b(css|scss|styles?|styling|tailwind|bootstrap|stylesheet|specificity|refactor styles?)\b/i;
const LAYOUT_RE = /\b(crud|resource list|master[- ]detail|wizard|settings|app shell|dashboard|list page|detail page|sidebar|empty state)\b/i;
const TYPO_RE = /\b(typograph\w*|font|density|spacing|line[- ]height|type scale)\b/i;
const REF_RE = /\b(reference|screenshot|mockup|giống)\b|https?:\/\//i;
const REF_LIKE = /\b(?:like|giống)\s+(?:the\s+)?[A-Z][A-Za-z]+\b/;
const REF_PRODUCT = /\b(linear|vercel|github|stripe|notion|raycast|fiori|carbon|spectrum|adobe|apple|shopify|polaris)\b(?!-)/i;
const SYSTEM_TASK = /\b(design[- ]system|tokens?|theme|theming|migrat\w*|rebrand|component library|storybook)\b/i;

const COLOR_RE = /\b(colou?rs?|palette|theme|theming|dark[- ]?mode|contrast|brand)\b|màu|giao diện tối/i;
const VISUAL_DIR_RE = /\b(visual direction|art direction|brand\w*|palette|colou?r scheme|theme|look and feel|aesthetic|mood ?board|style guide)\b/i;
const NEW_SCREEN_RE = /\b(new|add|create|build)\b[^.]{0,40}\b(page|screen|dashboard|workspace)\b/i;
const FRESH_DAYS = 180;
// Public vocabulary only: seeds never carry words from the prompt, project names, paths or URLs.
const SEED_FRAMEWORKS = new Set(['react', 'next', 'vue', 'nuxt', 'svelte', 'angular', 'astro']);
const SEED_LIBS = new Set(['shadcn', 'radix', 'headlessui', 'reka-ui', 'react-aria', 'ark-ui', 'nuxt-ui', 'bootstrap', 'antd', 'mui', 'chakra', 'mantine', 'tailwind', 'primevue', 'element-plus']);
const SEED_NOUN = { dashboard: 'dashboard KPI layout', table: 'data table filter toolbar', form: 'form validation layout', navigation: 'navigation sidebar', onboarding: 'onboarding flow', 'chat-ai': 'AI chat workspace', editor: 'editor workspace', mobile: 'mobile', settings: 'settings page', marketing: 'landing page', overlay: 'dialog overlay', 'data-viz': 'data visualization' };

/** Generic topic hints used to look up a fresh research-log entry. */
export function researchHints(detection = {}, context = {}) {
  const h = [...(detection.interfaceTypes ?? [])];
  if (detection.surface) h.push(detection.surface);
  if (COLOR_RE.test(context.prompt ?? '')) h.push('color', 'palette', 'theme');
  return h;
}

function buildSeeds(d, c) {
  const types = (d.interfaceTypes ?? []).filter((t) => SEED_NOUN[t]);
  const surface = d.surface === 'marketing' ? 'marketing site' : d.surface === 'product' ? 'enterprise' : '';
  const stackName = [c.framework, ...(c.componentLibraries ?? [])].filter((x) => SEED_FRAMEWORKS.has(x) || SEED_LIBS.has(x)).slice(0, 2).join(' ');
  const dense = (d.interfaceTypes ?? []).some((t) => ['table', 'dashboard', 'data-viz'].includes(t)) ? 'dense' : '';
  const year = new Date().getFullYear();
  const seeds = []; const push = (...w) => { const q = w.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(); if (q && !seeds.includes(q)) seeds.push(q); };
  const first = SEED_NOUN[types[0]] ?? 'application screen';
  push(surface, first, 'design patterns', year);
  if (types[1]) push(SEED_NOUN[types[1]], dense, 'UX best practices', year);
  else push(dense, 'product UI', first, 'usability best practices');
  if (COLOR_RE.test(c.prompt ?? '')) push('accessible color palette dark mode tokens', stackName, year);
  else if (stackName) push(stackName, first, 'component patterns', year);
  return seeds.slice(0, 3);
}

function decideResearch(d, c, hasMemory) {
  const seeds = buildSeeds(d, c); const prompt = c.prompt ?? '';
  if (d.depth === 'light') return { level: 'skip', reason: 'light-depth/small edit: no external research', seeds: [] };
  const fresh = c.researchStatus?.freshMatch;
  if (fresh) return { level: 'reuse', reason: `fresh research-log entry (${fresh.ageDays}d old) covers this surface`, reuse: { topic: fresh.topic, date: fresh.date }, seeds: [] };
  const greenfield = c.maturity === 'none' && !hasMemory;
  const redesign = /\b(redesign|re-design|revamp|overhaul|rebrand|thiet ke lai)\b/i.test(prompt.normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const vdir = VISUAL_DIR_RE.test(prompt);
  if (d.depth === 'deep') return { level: 'focused', reason: 'deep design work with no fresh research entry', seeds };
  if (redesign) return { level: 'focused', reason: 'redesign: gather current patterns first', seeds };
  if (greenfield) return { level: 'focused', reason: 'greenfield: no component dirs/design memory to anchor on', seeds };
  if (vdir) return { level: 'focused', reason: 'explicit visual-direction/brand/palette/theme intent', seeds };
  if (d.depth === 'standard' && NEW_SCREEN_RE.test(prompt)) return { level: 'light', reason: 'new significant screen: quick pattern check', seeds };
  return { level: 'skip', reason: 'existing patterns suffice for this standard-depth change', seeds: [] };
}

/**
 * @param detection result of detectUiTask
 * @param context   { framework, componentLibraries, styling, maturity, designMemory, tokenFiles, prompt, hasComponentsJson }
 */
export function routeDesign(detection = {}, context = {}) {
  const d = detection; const c = context;
  const types = d.interfaceTypes ?? []; const concerns = d.concerns ?? [];
  const libs = c.componentLibraries ?? []; const reasons = []; const conflicts = []; const exceptions = [];
  if (!d.isUi) return { primary: null, supporting: [], stack: null, phaseModules: { build: [], verify: [], critique: [] }, precedence: PRECEDENCE, conflicts, reasons: ['not a UI task'], exceptions, hints: [], extra: [], research: { level: 'skip', reason: 'not a UI task', seeds: [] } };

  const established = c.maturity === 'established'; const hasMemory = Boolean(c.designMemory?.path ?? c.designMemory);
  const systemTask = SYSTEM_TASK.test(c.prompt ?? '') || has(concerns, 'implementation-quality') && /design-system|tokens?/.test((c.prompt ?? '').toLowerCase());
  const marketing = d.surface === 'marketing' || has(types, 'marketing') && d.surface !== 'product';
  const greenfield = c.maturity === 'none' && !hasMemory;

  let primary;
  if (systemTask && (established || d.depth === 'deep' || !hasMemory) && SYSTEM_TASK.test(c.prompt ?? '')) { primary = 'design-system'; reasons.push('system/token/migration work'); }
  else if (marketing || (greenfield && d.surface !== 'product' && !types.some((x) => ['dashboard', 'table', 'form', 'settings'].includes(x)))) { primary = 'art-direction'; reasons.push(marketing ? 'marketing/landing/visual identity' : 'greenfield surface without product conventions'); }
  else { primary = 'product-ui'; reasons.push('product/application interface'); }

  // candidate supporting modules in priority order, each with why
  const cand = [];
  const add = (id, why) => { if (!cand.some((x) => x.id === id)) cand.push({ id, why }); };
  if (has(concerns, 'accessibility')) add('accessibility', 'accessibility concern');
  if (has(types, 'chat-ai')) add('ai-chat-patterns', 'chat/AI interface');
  if (has(types, 'table') || has(types, 'dashboard') || has(types, 'data-viz')) if (primary !== 'art-direction') add('data-dense-patterns', 'dense data surface');
  if (has(concerns, 'interaction') || has(types, 'overlay')) add('interaction-motion', 'interaction/motion concern');
  if (has(concerns, 'implementation-quality') && primary !== 'design-system') add('engineering-reuse', 'implementation/reuse concern');
  if (has(types, 'form') || has(types, 'navigation') || has(types, 'settings')) add('web-interface-guidelines', 'forms/navigation conventions');
  const prompt = c.prompt ?? '';
  if (THEME_RE.test(prompt) || has(concerns, 'theme')) add('tokens-theming', 'theme/tokens/colour concern');
  if (CSS_RE.test(prompt) && !systemTask) add('css-architecture', 'css/styling concern');
  if (LAYOUT_RE.test(prompt) && (d.depth !== 'light')) add('layout-patterns', 'screen pattern / new surface');
  if (TYPO_RE.test(prompt)) add('typography-density', 'typography/density concern');
  if (d.depth !== 'light') add('accessibility', 'baseline accessibility for non-trivial UI');
  if (d.depth === 'deep' || d.depth === 'standard') add('web-interface-guidelines', 'standard interface checks');
  if (!cand.length) add('engineering-reuse', 'default: reuse existing components');

  const refWanted = REF_PRODUCT.test(prompt) || REF_RE.test(prompt) || REF_LIKE.test(prompt);
  let supporting = cand.slice(0, DEFAULT_SUPPORT_CAP).map((x) => x.id);
  const wanted = cand.map((x) => x.id);
  const evidenceDemands = d.depth === 'deep' && has(concerns, 'accessibility') && has(types, 'chat-ai');
  if (evidenceDemands && wanted.length > DEFAULT_SUPPORT_CAP) {
    supporting = wanted.slice(0, DEFAULT_SUPPORT_CAP + 1);
    exceptions.push({ module: supporting[DEFAULT_SUPPORT_CAP], reason: 'deep depth + accessibility concern + chat/AI interface: third supporting module justified by evidence' });
  }
  if (refWanted && !supporting.includes('design-references')) {
    if (supporting.length >= DEFAULT_SUPPORT_CAP) exceptions.push({ module: 'design-references', reason: 'prompt names a product/screenshot/link reference: evidence-backed extra supporting module' });
    supporting.push('design-references');
  }
  // dropped candidates are visible, never silent
  const dropped = wanted.filter((x) => !supporting.includes(x));
  if (dropped.length) reasons.push(`not loaded (cap ${DEFAULT_SUPPORT_CAP}): ${dropped.join(', ')}`);

  const fw0 = c.framework;
  let stack = null;
  if (fw0 === 'vue' || fw0 === 'nuxt' || has(libs, 'nuxt-ui') || has(libs, 'reka-ui')) stack = 'stack-vue-nuxt';
  else if (fw0 === 'react' || fw0 === 'next' || has(libs, 'shadcn') || has(libs, 'radix') || has(libs, 'react-aria')) stack = 'stack-react';
  else if (has(libs, 'bootstrap')) stack = 'stack-bootstrap';
  const research = decideResearch(d, c, hasMemory);
  const extra = [];
  if (research.level === 'light' || research.level === 'focused') { extra.push('design-research'); exceptions.push({ module: 'design-research', reason: `research ${research.level}: ${research.reason} (does not count toward the supporting cap)` }); }
  if (COLOR_RE.test(prompt) && !supporting.includes('color')) { extra.push('color'); exceptions.push({ module: 'color', reason: 'prompt mentions colour/palette/theme/contrast/brand (does not count toward the supporting cap)' }); }
  const deepish = d.depth === 'standard' || d.depth === 'deep';
  const phaseModules = {
    build: [primary, ...supporting, ...extra, ...(stack ? [stack] : [])],
    verify: ['verification', ...(supporting.includes('accessibility') ? ['accessibility'] : []), ...(deepish ? ['ui-debt'] : [])],
    critique: d.depth === 'light' ? [] : ['critique-polish', ...(deepish ? ['visual-craft'] : [])],
  };

  const hints = [];
  const fw = c.framework;
  // only the frontend pack installs frontend-vue; a Vue app in a workspace member may not have it
  if ((fw === 'vue' || fw === 'nuxt') && fs.existsSync(new URL('../../skills/frontend-vue/SKILL.md', import.meta.url))) hints.push('.claude/skills/frontend-vue/SKILL.md');
  if (c.hasComponentsJson || has(libs, 'shadcn')) hints.push('shadcn present — follow its registry conventions, never run npx shadcn@latest automatically');
  if (libs.length) hints.push(`use existing component library: ${libs.join(', ')}`);

  // explicit resolutions where guidance sources disagree
  if (established || hasMemory) conflicts.push({ topic: 'fonts/palette', resolution: 'Keep the existing design system fonts (e.g. Inter/system fonts) and brand colors; rule 4 (established design system) outranks rule 7 (generic aesthetic defaults) and any "avoid Inter" advice.' });
  if (has(concerns, 'interaction') || has(types, 'overlay')) conflicts.push({ topic: 'motion vs reduced-motion', resolution: 'Rule 3 wins: every animation must have a prefers-reduced-motion fallback (remove or shorten to <=0.01s); motion guidance only applies where that holds.' });
  if (primary === 'art-direction' && (d.surface === 'mixed' || has(types, 'dashboard') || has(types, 'table'))) conflicts.push({ topic: 'marketing boldness vs operational density', resolution: 'Rule 2 wins for the product screens (dense, scannable, predictable); apply bold art direction only to marketing surfaces.' });
  if (primary === 'product-ui' && d.surface === 'mixed') conflicts.push({ topic: 'marketing boldness vs operational density', resolution: 'Operational screens keep density and consistency; marketing sections may be bolder within the same brand tokens.' });

  return { primary, supporting, extra, research, stack, phaseModules, precedence: PRECEDENCE, conflicts, reasons, exceptions, hints };
}
