// detect.mjs — decides whether a task touches UI and how deep the design work should go.
// Combines prompt semantics (EN + Vietnamese, with and without diacritics), file evidence and plan text.
import path from 'node:path';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const posix = (p) => String(p ?? '').replace(/\\/g, '/');

const UI_EXT = new Set(['.vue', '.svelte', '.tsx', '.jsx', '.astro', '.html', '.htm', '.css', '.scss', '.less', '.sass', '.hbs', '.ejs', '.njk', '.erb', '.cshtml', '.razor', '.xaml', '.storyboard', '.xib']);
const UI_DIR = /(^|\/)(components?|pages?|screens?|layouts?|views?|widgets?|ui|templates|styles?|app|routes|public)\//;
const UI_NAME = /(^|\/)(tailwind\.config\.[a-z]+|postcss\.config\.[a-z]+|uno\.config\.[a-z]+|[^/]*\.stories\.[a-z]+|[^/]*\.blade\.php|(design-)?tokens?\.(json|css|ts|js)|[^/]*\.tokens\.json|theme\.(ts|js|css|scss)|DESIGN\.md)$/i;
const BACKEND_EXT = new Set(['.sql', '.prisma', '.proto', '.tf', '.sh', '.go', '.rs', '.java', '.rb', '.php', '.py']);
const BACKEND_DIR = /(^|\/)(server|api|backend|workers?|jobs?|services?|migrations?|db|database|cron|queues?|cli|scripts|infra|handlers?)\//;
const BACKEND_NAME = /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*|worker\.[a-z]+|server\.[a-z]+|schema\.[a-z]+)$/i;

/** True when the path is (probably) a user-interface file. */
export function isUiFile(file) {
  const p = posix(file); const ext = path.extname(p).toLowerCase();
  if (/\.blade\.php$/i.test(p)) return true;
  if (UI_NAME.test(p)) return true;
  if (['.vue', '.svelte', '.astro', '.hbs', '.ejs', '.njk', '.erb', '.cshtml', '.razor', '.xaml', '.css', '.scss', '.less', '.sass', '.html', '.htm', '.tsx', '.jsx', '.storyboard', '.xib'].includes(ext)) return true;
  if (['.swift', '.kt', '.dart'].includes(ext)) return /(^|\/)(ui|widgets?|screens?|views?|components?|composables?|pages?)\//i.test(p) || /(View|Screen|Page|Widget|Composable)\.(swift|kt|dart)$/.test(p);
  if (['.ts', '.js', '.mjs'].includes(ext)) return /(^|\/)(components?|pages?|screens?|layouts?|views?|widgets?)\//.test(p) && !BACKEND_DIR.test(p);
  return false;
}

/** True when the path is (probably) server/data/infrastructure code. */
export function isBackendFile(file) {
  const p = posix(file); const ext = path.extname(p).toLowerCase();
  if (isUiFile(p)) return false;
  if (BACKEND_NAME.test(p)) return true;
  if (['.sql', '.prisma', '.proto', '.tf'].includes(ext)) return true;
  if (BACKEND_DIR.test(p)) return ['.ts', '.js', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.rb', '.php', '.kt', '.sh', '.cs'].includes(ext);
  return BACKEND_EXT.has(ext) && ext !== '.sh';
}

// [regex on normalized text, weight]
const UI_TERMS = [
  [/\b(ui|ux|gui|frontend|front-end|css|tailwind|stylesheet|dark ?mode|light ?mode|theming|responsive|breakpoint|viewport|layout|screen|screens|button|buttons|modal|dialog|popover|tooltip|dropdown|sidebar|navbar|navigation|toolbar|breadcrumb|landing|hero|homepage|dashboard|widget|icon|typography|font|animation|transition|hover|tap target|wireframe|mockup|figma|look and feel|accessib\w*|a11y|aria|contrast|screen reader|keyboard nav\w*|onboarding|toast|snackbar|skeleton|spinner|empty state|design system|design tokens?|storybook|settings page|profile page)\b/g, 2],
  [/\b(giao dien|man hinh|nut bam|nut|bieu mau|bo cuc|trang chu|thanh dieu huong|menu|thiet ke|mau sac|phong chu|hieu ung|do tuong phan|di dong|dien thoai|bang dieu khien|hop thoai|dep|xau|roi mat|kho nhin|kho tim|khong tim thay nut)\b/g, 2],
  [/\b(page|pages|component|components|form|forms|table|tables|menu|card|cards|tab|tabs|view|colou?r|colou?rs|spacing|padding|margin|label|style|styles|styled|theme|list|chart|graph|input field|checkbox|select|badge|avatar|mobile|tablet|visual|looks?|design)\b/g, 1],
  [/\b(trang|bang|form|danh sach|bieu do|o nhap|mau|khoang cach|nhan)\b/g, 1],
  [/\b(?:restyle|reskin|beautify|(?:redesign|re-design|revamp|overhaul|polish)\b[^.]{0,30}\b(?:app|apps|site|website|web ?app|product|checkout|interface)|make\b[^.]{0,30}\b(?:nicer|prettier|beautiful))\b/g, 1],
];
// "thẻ" (card) folds to the English article "the": count it with its diacritics, or in Vietnamese
// typed without any when the words around it name a card ("sua cai the", "the san pham").
const CARD_VI = /(?<!\p{L})thẻ(?!\p{L})/u;
const CARD_PLAIN = /\b(?:(?:sua|tao|xoa|doi|cac|cai)(?: lai| cai)? the(?! (?:nao|nay|kia|gioi)\b)|the (?:san pham|thanh vien|khach hang|nguoi dung|bai viet|thong tin))\b/;
const namesCard = (prompt, t) => { const raw = String(prompt).normalize('NFC').toLowerCase(); return CARD_VI.test(raw) || (!/\p{M}/u.test(raw.normalize('NFD')) && CARD_PLAIN.test(t)); };
const BACKEND_TERMS = /\b(api|apis|endpoint|endpoints|database|db|migration|migrations|schema|cron|worker|workers|queue|queues|job|jobs|cli|sql|backend|back-end|server|webhook|retry|orm|docker|dockerfile|kubernetes|deploy\w*|ci|pipeline|redis|kafka|grpc|rest|graphql resolver|cache|index|indexes|etl|batch|daemon|cau hinh may chu|co so du lieu|hang doi|dich vu)\b/g;

const TYPES = {
  dashboard: /\b(dashboard|admin panel|analytics|kpi|overview|bang dieu khien|bao cao)\b/,
  table: /\b(table|tables|datagrid|data grid|grid|bang|danh sach|sortable|pagination|filter\w*|list view)\b/,
  form: /\b(form|forms|input|inputs|field|fields|validation|checkout|sign ?up|sign ?in|login|wizard|bieu mau|dang ky|dang nhap)\b/,
  navigation: /\b(nav|navbar|navigation|sidebar|app shell|header|breadcrumbs?|tabs?|menu bar|thanh dieu huong)\b/,
  onboarding: /\b(onboarding|first[- ]run|welcome|tour|walkthrough|setup flow|huong dan)\b/,
  'chat-ai': /\b(chat|assistant|copilot|agent|agents|llm|streaming|prompt box|approval|approve|tool call|activity feed|ai\b|run view|agent run|tro ly)\b/,
  editor: /\b(editor|wysiwyg|rich text|canvas|code editor|markdown editor|timeline editor|trinh soan)\b/,
  mobile: /\b(mobile|ios|android|react native|flutter|swiftui|compose|touch|tap|di dong|dien thoai)\b/,
  settings: /\b(settings|preferences|profile page|account page|cai dat|tuy chon)\b/,
  marketing: /\b(landing|hero|marketing|homepage|home page|pricing page|waitlist|portfolio|trang chu|trang dich)\b/,
  overlay: /\b(modal|dialog|popover|tooltip|dropdown|menu|toast|snackbar|notification|drawer|sheet|hop thoai|thong bao)\b/,
  'data-viz': /\b(chart|charts|graph|plot|visuali[sz]ation|heatmap|sparkline|bieu do)\b/,
};
const CONCERNS = {
  layout: /\b(layout|grid|spacing|alignment|align|hierarchy|bo cuc|khoang cach|sidebar|whitespace|padding|margin)\b/,
  'visual-identity': /\b(brand|branding|color|colour|palette|typography|font|theme|visual|aesthetic|look|style|logo|dark mode|dep|mau sac|phong chu|professional|redesign)\b/,
  interaction: /\b(animation|animate|transition|motion|hover|interaction|micro-?interaction|loading|skeleton|feedback|gesture|hieu ung)\b/,
  accessibility: /\b(accessib\w*|a11y|aria|wcag|screen reader|contrast|keyboard|focus|tab order|reduced motion|alt text|tap target|touch target|do tuong phan)\b/,
  'implementation-quality': /\b(component|components|refactor|reuse|design system|tokens?|storybook|css|tailwind|migrat\w*|consistent|consistency)\b/,
  responsive: /\b(responsive|mobile|tablet|breakpoint|viewport|small screen|narrow|di dong|dien thoai|overflow|cut off|truncat\w*)\b/,
};
const DEEP = /\b(redesign|re-design|revamp|overhaul|rebrand|from scratch|greenfield|brand new (app|product|site)|new product|(look|looks|feel) (more )?(professional|polished|modern|premium)|professional(ly)?[- ]look\w*|design[- ]system migration|migrate (the )?(app |ui )?to (a |the )?(new )?design[- ]system|whole app|entire app|every screen|all screens|improve (the )?(whole|entire) (app|ui|interface)|thiet ke lai|toan bo giao dien|lam dep toan bo|giao dien chuyen nghiep|nhin chuyen nghiep|\/ukit:uiux improve)\b|\bdesign system migration\b/;
const LIGHT = /\b(tweak|nudge|colou?r|spacing|padding|margin|typo|label|copy|wording|rename|text|align|alignment|icon size|font size|border|radius|shadow|tooltip text|doi mau|doi chu|chinh|can le)\b/;
const NEWSURFACE = /\b(new|add|create|build|implement|design|them|tao|xay dung|lam)\b[^.]{0,40}\b(page|screen|view|dashboard|feature|flow|wizard|modal|dialog|form|table|trang|man hinh|tinh nang|bang|bieu mau|step|buoc|approval)\b/;
const MARKETING = /\b(landing|hero|marketing|homepage|home page|pricing page|waitlist|portfolio|brand site|trang chu|trang dich)\b/;
const PRODUCT = /\b(dashboard|admin|table|form|settings|crm|erp|app|workflow|inbox|editor|console|panel|saas|enterprise|internal tool|bang dieu khien|cai dat)\b/;
const PLAN_UI = /\b(page|component|modal|dialog|route|screen|view|layout|template|stylesheet|sidebar|form|button)\b/g;

function score(text, terms) {
  let s = 0;
  for (const [re, w] of terms) { const m = text.match(re); if (m) s += w * new Set(m).size; }
  return s;
}

/**
 * @returns {{isUi:boolean, confidence:number, depth:'none'|'light'|'standard'|'deep', surface:string|null,
 *   interfaceTypes:string[], concerns:string[], backendOnly:boolean, reasons:string[]}}
 */
export function detectUiTask({ prompt = '', files = [], planText = '' } = {}) {
  const t = norm(prompt); const plan = norm(planText);
  const list = (Array.isArray(files) ? files : []).map(posix).filter(Boolean);
  const uiFiles = list.filter(isUiFile); const beFiles = list.filter(isBackendFile);
  const reasons = [];
  const p = score(t, UI_TERMS) + (namesCard(prompt, t) ? 1 : 0); const b = 2 * new Set(t.match(BACKEND_TERMS) || []).size;
  const planHits = new Set(plan.match(PLAN_UI) || []).size; const pl = Math.min(planHits, 3);
  const arrowAi = TYPES['chat-ai'].test(t) && /\b(step|view|panel|screen|ui|button|approval|display|show|render)\b/.test(t);
  const pEff = p + (arrowAi ? 2 : 0);

  let isUi;
  if (uiFiles.length) { isUi = true; reasons.push(`ui files: ${uiFiles.slice(0, 3).join(', ')}`); }
  else if (pEff >= 2 && pEff >= b) { isUi = true; reasons.push('prompt describes interface work'); }
  else if (pEff >= 1 && b === 0 && !beFiles.length) { isUi = true; reasons.push('weak ui wording, no backend evidence'); }
  else if (pl >= 2 && b === 0) { isUi = true; reasons.push('plan mentions pages/components'); }
  else isUi = false;
  if (isUi && pEff > 0 && uiFiles.length === 0) reasons.push(`prompt ui score ${pEff}`);
  const backendOnly = !isUi && (b > 0 || beFiles.length > 0);
  if (backendOnly) reasons.push(beFiles.length ? `backend files: ${beFiles.slice(0, 3).join(', ')}` : 'backend wording only');
  if (isUi && (b > 0 || beFiles.length)) reasons.push('mixed ui + backend');

  const all = `${t} ${plan}`;
  const interfaceTypes = isUi ? Object.keys(TYPES).filter((k) => TYPES[k].test(all)) : [];
  if (isUi && uiFiles.some((f) => /\.(swift|kt|dart)$/.test(f)) && !interfaceTypes.includes('mobile')) interfaceTypes.push('mobile');
  if (isUi && uiFiles.some((f) => /table/i.test(path.basename(f))) && !interfaceTypes.includes('table')) interfaceTypes.push('table');
  const concerns = isUi ? Object.keys(CONCERNS).filter((k) => CONCERNS[k].test(all)) : [];
  if (isUi && !concerns.length) concerns.push('layout');
  if (isUi && uiFiles.length && !concerns.includes('implementation-quality')) concerns.push('implementation-quality');

  let depth = 'none';
  if (isUi) {
    if (DEEP.test(all)) depth = 'deep';
    else if (NEWSURFACE.test(t) || NEWSURFACE.test(plan) || interfaceTypes.length >= 3) depth = 'standard';
    else if (LIGHT.test(t) && !interfaceTypes.some((x) => ['dashboard', 'chat-ai', 'onboarding', 'editor'].includes(x))) depth = 'light';
    else depth = 'standard';
    reasons.push(`depth ${depth}`);
  }

  let surface = null;
  if (isUi) {
    const m = MARKETING.test(all); const pr = PRODUCT.test(all) || interfaceTypes.some((x) => ['dashboard', 'table', 'form', 'settings', 'chat-ai', 'editor'].includes(x));
    surface = m && pr ? 'mixed' : m ? 'marketing' : pr ? 'product' : null;
  }
  const evidence = Math.min(1, 0.15 * pEff + (uiFiles.length ? 0.4 : 0) + 0.1 * pl);
  const confidence = isUi ? Math.round(Math.max(0.35, Math.min(0.98, 0.3 + evidence - (b ? 0.1 : 0))) * 100) / 100
    : Math.round(Math.min(0.95, 0.6 + 0.1 * (b / 2) + (beFiles.length ? 0.15 : 0)) * 100) / 100;
  return { isUi, confidence, depth, surface, interfaceTypes, concerns, backendOnly, reasons };
}
