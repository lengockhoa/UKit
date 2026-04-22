const GENERIC_STOPWORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'be', 'by', 'do', 'for', 'from', 'help', 'i', 'in', 'into',
  'is', 'it', 'me', 'my', 'of', 'on', 'or', 'please', 'the', 'this', 'that', 'to', 'with',
  'ban', 'cho', 'cua', 'di', 'dung', 'giup', 'hay', 'khong', 'la', 'lam', 'luon', 'mot', 'nay',
  'neu', 'nhung', 'nua', 'roi', 'toi', 'tren', 'truoc', 'va', 'voi',
]);

const VIETNAMESE_PHRASE_ALIASES = [
  { regex: /\bbo nho dem\b/gu, expansions: ['cache'] },
  { regex: /\bduong dan\b/gu, expansions: ['route', 'path'] },
  { regex: /\bxac thuc\b/gu, expansions: ['auth', 'authentication'] },
  { regex: /\bdang nhap\b/gu, expansions: ['login', 'signin', 'auth'] },
  { regex: /\bquyen truy cap\b/gu, expansions: ['permission', 'access'] },
  { regex: /\bkiem tra\b/gu, expansions: ['review', 'check', 'verify'] },
  { regex: /\bbao mat\b/gu, expansions: ['security'] },
  { regex: /\bco so du lieu\b/gu, expansions: ['database'] },
  { regex: /\btai lieu\b/gu, expansions: ['docs', 'documentation'] },
  { regex: /\bgiao dien\b/gu, expansions: ['ui', 'interface', 'frontend'] },
  { regex: /\bthanh phan\b/gu, expansions: ['component'] },
  { regex: /\bkiem thu\b/gu, expansions: ['test', 'testing'] },
  { regex: /\bbo cuc\b/gu, expansions: ['layout'] },
];

const VIETNAMESE_TOKEN_ALIASES = new Map([
  ['sua', ['fix']],
  ['loi', ['bug', 'error']],
  ['them', ['add']],
  ['xoa', ['delete', 'remove']],
  ['quyen', ['permission', 'access']],
  ['token', ['token']],
  ['cache', ['cache']],
  ['route', ['route', 'path']],
  ['path', ['path', 'route']],
  ['helper', ['helper']],
  ['docker', ['docker']],
  ['compose', ['compose']],
  ['page', ['page']],
  ['component', ['component']],
  ['test', ['test', 'testing']],
  ['soat', ['review', 'audit']],
  ['trien', ['implement', 'build', 'ship']],
  ['khai', ['implement', 'build', 'ship']],
]);

export function buildRouteSignalText(...values) {
  const baseText = values
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join('\n');

  if (!baseText) {
    return '';
  }

  const withCamelBoundaries = addCamelBoundaries(baseText);
  const foldedLower = foldTextForSearch(withCamelBoundaries);
  const baseTokens = tokenizeFoldedText(foldedLower);
  const aliasTokens = collectVietnameseAliasTokens(foldedLower, baseTokens);

  return [
    String(baseText).toLowerCase(),
    foldedLower,
    [...new Set([...baseTokens, ...aliasTokens])].join(' '),
  ].filter(Boolean).join('\n');
}

export function buildSearchDescriptor(value, { expandVietnameseAliases = false } = {}) {
  const withCamelBoundaries = addCamelBoundaries(value);
  const foldedLower = foldTextForSearch(withCamelBoundaries);
  const tokens = new Set(tokenizeFoldedText(foldedLower));

  if (expandVietnameseAliases) {
    for (const token of collectVietnameseAliasTokens(foldedLower, tokens)) {
      tokens.add(token);
    }
  }

  return {
    rawLower: foldedLower,
    tokens,
    compact: [...tokens].join(''),
  };
}

function addCamelBoundaries(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

function tokenizeFoldedText(value) {
  return String(value || '')
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !GENERIC_STOPWORDS.has(token));
}

function collectVietnameseAliasTokens(foldedLower, baseTokens) {
  const aliases = [];

  for (const entry of VIETNAMESE_PHRASE_ALIASES) {
    entry.regex.lastIndex = 0;
    if (!entry.regex.test(foldedLower)) {
      continue;
    }
    aliases.push(...entry.expansions);
  }

  for (const token of baseTokens) {
    aliases.push(...(VIETNAMESE_TOKEN_ALIASES.get(token) ?? []));
  }

  return [...new Set(
    aliases
      .map((token) => foldTextForSearch(token))
      .filter((token) => token.length >= 2 && !GENERIC_STOPWORDS.has(token)),
  )];
}

function foldTextForSearch(value) {
  return String(value || '')
    .replaceAll('đ', 'd')
    .replaceAll('Đ', 'D')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}
