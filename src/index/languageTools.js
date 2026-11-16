const GENERIC_STOPWORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'be', 'by', 'do', 'for', 'from', 'help', 'i', 'in', 'into',
  'is', 'it', 'me', 'my', 'of', 'on', 'or', 'please', 'the', 'this', 'that', 'to', 'with',
  'ban', 'cho', 'cua', 'di', 'dung', 'giup', 'hay', 'khong', 'la', 'lam', 'luon', 'mot', 'nay',
  'neu', 'nhung', 'nua', 'roi', 'toi', 'tren', 'truoc', 'va', 'voi',
]);

const VIETNAMESE_PHRASE_ALIASES = [
  // Bigrams only: the unigrams "trien"/"khai" also fold "tiến triển" (progress) / "khai" in unrelated
  // words onto implement/build/ship, which selected the delivery skill for progress questions (3.5.8).
  { regex: /\btrien khai\b/gu, expansions: ['implement', 'deploy', 'ship'] },
  { regex: /\bphat trien\b/gu, expansions: ['develop', 'build'] },
  { regex: /\bkhai bao\b/gu, expansions: ['declare'] },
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
  // General programming vocabulary (diacritics folded; matches with or without accents).
  { regex: /\bnhay cam\b/gu, expansions: ['sensitive'] },
  { regex: /\bbi mat\b/gu, expansions: ['secret'] },
  { regex: /\bgia tri\b/gu, expansions: ['value'] },
  { regex: /\bvan ban\b/gu, expansions: ['text'] },
  { regex: /\bsao luu\b/gu, expansions: ['backup'] },
  { regex: /\bkhoi phuc\b/gu, expansions: ['restore', 'recover'] },
  { regex: /\bdinh danh\b/gu, expansions: ['identity', 'id'] },
  { regex: /\bdu an\b/gu, expansions: ['project'] },
  { regex: /\bthu muc\b/gu, expansions: ['directory', 'dir', 'folder'] },
  { regex: /\bphan loai\b/gu, expansions: ['classify', 'category'] },
  { regex: /\buoc tinh\b/gu, expansions: ['estimate'] },
  { regex: /\bcong chan\b/gu, expansions: ['gate', 'guard'] },
  { regex: /\bcap nhat\b/gu, expansions: ['update'] },
  { regex: /\bgo cai dat\b/gu, expansions: ['uninstall'] },
  { regex: /\bcai dat\b/gu, expansions: ['install', 'setup'] },
  { regex: /\bcau hinh\b/gu, expansions: ['config', 'configuration'] },
  { regex: /\bbao cao\b/gu, expansions: ['report'] },
  { regex: /\blich su\b/gu, expansions: ['history'] },
  { regex: /\bnhat ky\b/gu, expansions: ['log'] },
  { regex: /\bchi muc\b/gu, expansions: ['index'] },
  { regex: /\bxu ly\b/gu, expansions: ['handle', 'process'] },
  { regex: /\bphan tich\b/gu, expansions: ['parse', 'analyze'] },
  { regex: /\bhet han\b/gu, expansions: ['expire', 'expiry'] },
  { regex: /\bchup anh\b/gu, expansions: ['snapshot'] },
  { regex: /\bhoan tac\b/gu, expansions: ['rollback', 'revert'] },
  { regex: /\bnguoi dung\b/gu, expansions: ['user'] },
  { regex: /\bthong bao\b/gu, expansions: ['notify', 'message'] },
  { regex: /\bsap xep\b/gu, expansions: ['sort'] },
  { regex: /\bdang ky\b/gu, expansions: ['register'] },
  { regex: /\btham so\b/gu, expansions: ['argument', 'param', 'option'] },
  { regex: /\bket qua\b/gu, expansions: ['result'] },
  { regex: /\bmac dinh\b/gu, expansions: ['default'] },
  { regex: /\bdau vao\b/gu, expansions: ['input'] },
  { regex: /\bdau ra\b/gu, expansions: ['output'] },
  { regex: /\bhang doi\b/gu, expansions: ['queue'] },
  { regex: /\bma hoa\b/gu, expansions: ['encode', 'encrypt'] },
  { regex: /\bgiai ma\b/gu, expansions: ['decode', 'decrypt'] },
  { regex: /\bbo nho\b/gu, expansions: ['memory'] },
  { regex: /\bcanh bao\b/gu, expansions: ['warning', 'warn'] },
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
  ['kho', ['store', 'storage']],
  ['ghi', ['write', 'record']],
  ['doc', ['read']],
  ['luu', ['save', 'store', 'persist']],
  ['tim', ['find', 'search', 'resolve']],
  ['hong', ['broken', 'repair']],
  ['phut', ['minute', 'minutes']],
  ['ham', ['function']],
  ['bien', ['variable']],
  ['lop', ['class']],
  ['lenh', ['command']],
  ['chay', ['run', 'execute']],
  ['phien', ['session']],
  ['loc', ['filter']],
  ['gui', ['send', 'dispatch']],
  ['khoa', ['lock']],
  ['huy', ['cancel', 'abort']],
  ['quyet', ['decision']],
]);

// Query-time light stemming: adds the singular/base form of an English query word so
// 'files' reaches `file`, 'checks' reaches `check`, 'written' reaches `write`. Added next
// to the original token, never in place of it, and never applied to indexed text.
const IRREGULAR_STEMS = new Map([
  ['written', 'write'], ['wrote', 'write'], ['built', 'build'], ['ran', 'run'], ['saved', 'save'],
  ['found', 'find'], ['sent', 'send'], ['made', 'make'], ['read', 'read'], ['began', 'begin'],
]);

const STEM_MIN_QUERY_TOKENS = 5;

function stemToken(token) {
  if (!/^[a-z]+$/.test(token) || token.length < 4) {
    return null;
  }
  if (IRREGULAR_STEMS.has(token)) {
    return IRREGULAR_STEMS.get(token);
  }
  let stem = null;
  if (token.endsWith('ies') && token.length > 4) {
    stem = `${token.slice(0, -3)}y`;
  } else if (/(?:ches|shes|xes|sses)$/.test(token)) {
    stem = token.slice(0, -2);
  } else if (token.endsWith('s') && !/(?:ss|us|is|as|os)$/.test(token)) {
    stem = token.slice(0, -1);
  } else if (token.endsWith('ing') && token.length > 5) {
    stem = token.slice(0, -3);
  } else if (token.endsWith('ed') && token.length > 4) {
    stem = token.endsWith('ied') ? `${token.slice(0, -3)}y` : token.slice(0, -2);
  }
  return stem && stem.length >= 3 && stem !== token ? stem : null;
}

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
    // Stems only for question-like queries: identifier-style queries (findRelatedItemIds,
    // collectVietnameseAliasTokens) must keep matching exact tokens.
    if (tokens.size >= STEM_MIN_QUERY_TOKENS) {
      for (const token of [...tokens]) {
        const stem = stemToken(token);
        if (stem && !GENERIC_STOPWORDS.has(stem)) {
          tokens.add(stem);
        }
      }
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

// ── Fuzzy identifier resolution ──
// Shared by resolveSymbolCandidates (queryIndex.js) and scoreDirectFileMatch's
// symbol_fuzzy tier: camelCase/snake_case/kebab-case identifiers normalize to
// the same folded token sequence, ordered subsequences bridge compacted queries
// ('checknull' ⊂ check_if_is_null), and a bounded Damerau distance catches
// misspellings ('custmer_code' → 'customer_code').

export function normalizeIdentifierTokens(value) {
  return tokenizeFoldedText(foldTextForSearch(addCamelBoundaries(value)));
}

// Query variants for phrase-level matching: the folded text as-is, then the
// Vietnamese phrase aliases rewritten in place ('kiem tra null' → 'check null'),
// then token-level aliases. Each variant is an ordered, deduped token list.
export function expandIdentifierQueryVariants(value) {
  const folded = foldTextForSearch(value);
  const variants = [tokenizeFoldedText(folded)];

  for (const entry of VIETNAMESE_PHRASE_ALIASES) {
    entry.regex.lastIndex = 0;
    if (!entry.regex.test(folded)) {
      continue;
    }
    for (const expansion of entry.expansions) {
      entry.regex.lastIndex = 0;
      variants.push(tokenizeFoldedText(folded.replace(entry.regex, expansion)));
    }
  }

  variants.push(variants[0].map((token) => VIETNAMESE_TOKEN_ALIASES.get(token)?.[0] ?? token));

  const seen = new Set();
  return variants
    .map((tokens) => [...new Set(tokens)])
    .filter((tokens) => tokens.length > 0)
    .filter((tokens) => {
      const key = tokens.join('\u0000');
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

// `queryTokens` fits inside `symbolTokens` in order ('check null' ⊆ check,if,null).
export function isOrderedTokenSubsequence(queryTokens, symbolTokens) {
  if (queryTokens.length === 0 || queryTokens.length > symbolTokens.length) {
    return false;
  }
  let cursor = 0;
  for (const token of symbolTokens) {
    if (token === queryTokens[cursor]) {
      cursor += 1;
      if (cursor === queryTokens.length) {
        return true;
      }
    }
  }
  return false;
}

// Character-level ordered containment on compacted forms ('checknull' ⊂ 'checkifnull').
export function isCompactCharSubsequence(queryCompact, symbolCompact) {
  if (!queryCompact || queryCompact.length > symbolCompact.length) {
    return false;
  }
  let cursor = 0;
  for (const char of symbolCompact) {
    if (char === queryCompact[cursor]) {
      cursor += 1;
      if (cursor === queryCompact.length) {
        return true;
      }
    }
  }
  return false;
}

// Damerau-Levenshtein (with transpositions), bounded: anything farther than
// `maxDistance` short-circuits to maxDistance + 1 so callers can treat the
// result as "beyond threshold" without walking the full matrix.
export function boundedDamerauDistance(a, b, maxDistance = 2) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left === right) {
    return 0;
  }
  if (Math.abs(left.length - right.length) > maxDistance) {
    return maxDistance + 1;
  }

  let prevPrev = null;
  let prev = Array.from({ length: right.length + 1 }, (_, j) => j);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= right.length; j += 1) {
      const substitutionCost = left[i - 1] === right[j - 1] ? 0 : 1;
      let value = Math.min(
        prev[j] + 1,
        current[j - 1] + 1,
        prev[j - 1] + substitutionCost,
      );
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, prevPrev[j - 2] + 1);
      }
      current[j] = value;
      if (value < rowMin) {
        rowMin = value;
      }
    }
    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }
    prevPrev = prev;
    prev = current;
  }
  return prev[right.length];
}

// Minimum length both compacts must reach before edit-distance fuzzy matching
// applies — short identifiers (< 6) produce too many false neighbors.
export const FUZZY_EDIT_DISTANCE_MIN_LENGTH = 6;
