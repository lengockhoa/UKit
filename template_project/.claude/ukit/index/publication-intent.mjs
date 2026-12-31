// Canonical task semantics; intent never grants authorization or proves completion.
import crypto from 'node:crypto';
export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:e806731044567e3705c18e93b106f85f812d19a6e1e8f960d83cdf4e3900047b';

export function semanticContractIdentity({ promptText = '', targetFile = '', taskInstanceId = null } = {}) {
  return { taskInstanceId, targetFile, engineVersion: SEMANTIC_ENGINE_VERSION,
    promptFingerprint: crypto.createHash('sha256').update(String(promptText)).digest('hex') };
}

const semanticContractShape = (contract) => JSON.stringify([
  contract?.taskKind, contract?.publication === true, contract?.operationGoal ?? null, contract?.operationGoals ?? null,
  contract?.configurationScope ?? null, contract?.releasePolicy ?? null, contract?.conditionalObligations ?? null,
  contract?.reportArtifact ?? null, contract?.verificationOnly === true, contract?.statusReport === true, contract?.stateVerification === true, contract?.stateAction === true, contract?.stateConditionalStop === true, (contract?.stateTargets || []).join(','),
  [...(contract?.completionEvidence || [])].sort(),
]);
export function compareSemanticContracts({ stored, fresh, previousIdentity, identity }) {
  if (semanticContractShape(stored) === semanticContractShape(fresh)) return { status: 'equal', identity };
  const sameInput = previousIdentity && previousIdentity.taskInstanceId === identity.taskInstanceId
    && previousIdentity.promptFingerprint === identity.promptFingerprint && previousIdentity.targetFile === identity.targetFile;
  const status = sameInput && previousIdentity.engineVersion === identity.engineVersion ? 'invariant-violation'
    : sameInput ? 'engine-migration' : previousIdentity ? 'input-change' : 'legacy-migration';
  return { status, identity, previousIdentity, stored, rederived: fresh };
}
const foldIntent = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

// The analysers are pure functions of their arguments but one hook run asks the same question about the same
// prompt dozens of times. Memoise per exact input (bounded, insertion-order eviction) and hand every caller its
// own structuredClone, so no caller can mutate the cache or another caller's result.
const SEMANTIC_MEMO_LIMIT = 16;
const memoCloned = (cache, key, compute) => {
  const hit = cache.get(key);
  if (hit !== undefined) return structuredClone(hit);
  const value = compute();
  if (cache.size >= SEMANTIC_MEMO_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, structuredClone(value));
  return value;
};
// One prompt is read by many questions that each rebuild the same pure text passes; on a long paste those repeats
// were most of the router's time. Only long texts are kept, so the many one-line clauses cannot push them out.
const TEXT_MEMO_MIN = 256;
const textPasses = new Map();
const remember = (pass, text, extra, compute) => {
  if (typeof text !== 'string' || text.length < TEXT_MEMO_MIN) return compute();
  let cache = textPasses.get(pass);
  if (!cache) textPasses.set(pass, cache = new Map());
  const key = extra === '' ? text : JSON.stringify([text, extra]);
  if (cache.has(key)) return cache.get(key);
  const value = compute();
  if (cache.size >= SEMANTIC_MEMO_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  return value;
};
const analyzeMemo = new Map();
const analyzeKey = ({ promptText = '', targetFile = '', taskInstanceId = null, sessionId = null } = {}) =>
  JSON.stringify([String(promptText), targetFile, taskInstanceId, sessionId]);
export function analyzeTaskIntent({ promptText = '', targetFile = '', taskInstanceId = null, sessionId = null } = {}) {
  return memoCloned(analyzeMemo, analyzeKey({ promptText, targetFile, taskInstanceId, sessionId }),
    () => analyzeTaskIntentUncached({ promptText, targetFile, taskInstanceId, sessionId }));
}
// Token by token: one pattern over the whole clause retried every "/" of a long slash run.
function sourcePathIn(text) {
  for (const [token] of text.matchAll(/[\w./-]+/g)) {
    if (!token.includes('/') || !/\.[cm]?[jt]sx?\b/.test(token)) continue;
    const found = token.match(/\b((?:[\w.-]+\/)+[\w.-]+\.[cm]?[jt]sx?)\b/)?.[1];
    if (found) return found;
  }
  return undefined;
}

// A short unit repeated past any written text (spaces, separators, "a a a") and a run of blank lines carry no
// meaning, and the clause and line patterns below rescan them from every position.
// The pattern for that tries four unit lengths at every position, so it only runs on a text that has such a run.
const hasLongRun = (text) => {
  for (let unit = 1; unit <= 4; unit += 1) {
    for (let at = unit, same = 0; at < text.length; at += 1) {
      if (text.charCodeAt(at) !== text.charCodeAt(at - unit)) same = 0;
      else if (++same >= 40 * unit) return true;
    }
  }
  return false;
};
const squeezeUnits = (text) => (hasLongRun(text) ? text.replace(/([^]{1,4}?)\1{40,}/g, (_run, unit) => unit.repeat(40)) : text);
export const squeezeRuns = (text) => squeezeUnits(String(text))
  .replace(/\n(?:[^\S\n]*\n){2,}/g, '\n\n');
function analyzeTaskIntentUncached({ promptText = '', targetFile = '', taskInstanceId = null, sessionId = null } = {}) {
  promptText = squeezeRuns(promptText);
  const original = String(promptText);
  const spans = [];
  let fence = null;
  let description = false;
  let offset = 0;
  for (const rawLine of original.split(/(?<=\n)/)) {
    const label = foldIntent(rawLine).replace(/^[\s#*\d.)-]+/, '').trim();
    const bullet = /^\s*(?:[-*+•]|\d+[.)])\s+/.test(rawLine);
    const marker = rawLine.match(/^\s*(`{3,}|~{3,})/);
    if (marker) fence = fence ? null : marker[1][0];
    const execution = /^(?:now |then |please )*(?:execute|perform|follow|run)\b.*\b(?:steps?|workflow|instructions)\b|^(?:instructions|commands|yeu cau)\s*:/.test(label);
    if (execution) description = false;
    else if (/\b(?:examples?|cases|inputs?|reproductions?|history|historical|observed|expected|distinguish|compare|checklist|findings)\b[^\n]*:\s*$/.test(label)) description = true;
    else if (!bullet && label && !/:\s*$/.test(label)) description = false;
    const parts = [...rawLine.replace(/\r/g, ' ').matchAll(/.+?(?:[;\n]|\.(?=\s|$)|(?=(?<!\s)\s*(?:,\s*)?(?:but|then|however|nhưng|sau đó)\s+(?:(?:now|please|run)\s+)*(?:implement|fix|repair|modify|edit|apply|restart|deploy|publish|git|sửa)\b)|$)/gi)];
    for (const part of parts) {
      const raw = rawLine.slice(part.index, part.index + part[0].length);
      const text = foldIntent(raw);
      const quoted = Boolean(marker || fence || /^\s*>/.test(raw));
      const context = quoted ? 'quotation' : description && bullet ? 'description' : 'instruction';
      const polarity = /\b(?:do not|don't|never|must not|no|khong|chua|prohibited|forbidden|banned)\b/.test(text) || /đừng/i.test(raw) ? 'prohibited' : 'affirmative';
      const condition = text.match(/\b(?:if|neu|sau khi|only if|only when|only after|only once)\b[^,;.\n]*/)?.[0] || null;
      spans.push({ start: offset + part.index, end: offset + part.index + raw.length, raw,
        context, polarity, condition, activation: condition ? 'pending' : context !== 'instruction' || polarity === 'prohibited' ? 'inactive' : 'eligible' });
    }
    offset += rawLine.length;
  }
  for (let index = 1; index < spans.length; index += 1) {
    const span = spans[index];
    if (!span.condition && /^\s*otherwise\b/.test(foldIntent(span.raw)) && spans[index - 1].condition) {
      span.condition = `otherwise:${spans[index - 1].condition}`;
      span.activation = 'pending';
    }
  }
  let semanticInput = original;
  // Preserve the existing native preflight and defect-repair lifecycles. Other
  // leading predicates have no receipt resolver yet: retain them as pending
  // obligations rather than upgrading their consequence into an immediate order.
  const nativeReleasePolicy = classifySemanticText({ promptText: original, targetFile }).releasePolicy;
  const deferredSpans = new Set(spans.filter(span => span.context === 'instruction'
    && span.polarity === 'affirmative' && span.condition
    && /^(?:[-*+•\d.)\s]*)(?:if|neu|only if|only when|only after|only once)\b/.test(foldIntent(span.raw))
    && !nativeReleasePolicy && !VERIFICATION_GOAL.test(foldIntent(original))
    && !defectRepairBranches(foldIntent(span.raw)).length
    && ordersPublicationText(foldIntent(span.raw).replace(/^[^,]*,\s*/, ''))));
  spans.forEach((span, index) => {
    const folded = foldIntent(span.raw);
    if (span.context === 'instruction' && span.polarity === 'affirmative' && span.condition
      && /\b(?:phat hanh|xuat ban)\s+npm\b/.test(folded)
      && /\b(?:neu|sau khi)\b/.test(span.condition) && !nativeReleasePolicy) deferredSpans.add(span);
    const verb = folded.match(CONDITIONAL_RUNTIME_VERB);
    const cond = span.condition ? folded.indexOf(span.condition) : -1;
    if (!verb || cond < 0 || span.context !== 'instruction' || span.polarity !== 'affirmative' || nativeReleasePolicy
      || CONDITIONAL_RUNTIME_EXCLUDED.test(folded)) return;
    const governed = verb.index >= cond || /^(?:only\s+(?:if|when)|unless)\b/.test(span.condition);
    if (!NEED_OR_FAILURE_CONDITION.test(span.condition)) return;
    const leadsVerification = VERIFICATION_LEAD.test(folded.slice(0, cond)) && cond > 0
      || spans.slice(0, index).some(prior => prior.context === 'instruction' && prior.polarity === 'affirmative'
        && !prior.condition && VERIFICATION_LEAD.test(foldIntent(prior.raw)));
    if (governed && leadsVerification) deferredSpans.add(span);
  });
  // An explicit alternative links both consequences. Keep the unconditional
  // review prefix, but do not require a repair before its review has found one.
  const alternatives = spans.filter(span => span.condition?.startsWith('otherwise:'));
  for (const alternative of alternatives) {
    const preceding = spans[spans.indexOf(alternative) - 1];
    if (preceding.context === 'instruction' && preceding.polarity === 'affirmative'
      && alternative.context === 'instruction' && alternative.polarity === 'affirmative') {
      deferredSpans.add(preceding);
      deferredSpans.add(alternative);
    }
  }
  for (const span of [...spans].reverse()) {
    const approvalPending = span.condition && /\b(?:approv\w*|permission|authori[sz]\w*)\b/.test(span.condition);
    const evidenceStatement = /^\s*git\s+commit\s*(?:\/|va)\s*github\s+release\s+khong\s+(?:duoc tinh la hoan thanh|phai\s+(?:la\s+)?(?:san pham\s+)?(?:hoan tat|hoan thanh))\s*[.!]?\s*$/.test(foldIntent(span.raw));
    if (span.context === 'quotation' || span.context === 'description' || approvalPending || deferredSpans.has(span) || evidenceStatement) {
      // Retain the prefix before a comma-introduced postfix repair condition.
      // Leading conditions and otherwise consequences are masked in full.
      const folded = foldIntent(span.raw);
      const coordinatedRelease = folded.match(/\b(?:va|roi)\s+(?:phat hanh|xuat ban)\s+npm\b/);
      const prefix = deferredSpans.has(span) && !/^(?:\s*)(?:if|neu|only if|only when|only after|only once|otherwise)\b/.test(folded)
        ? coordinatedRelease && /\b(?:neu|sau khi)\b/.test(span.condition || '')
          ? span.raw.slice(0, coordinatedRelease.index)
          : span.raw.match(/^[^,]*,/)?.[0] || '' : '';
      const masked = prefix + span.raw.slice(prefix.length).replace(/[^\r\n]/g, ' ');
      semanticInput = semanticInput.slice(0, span.start) + masked + semanticInput.slice(span.end);
    }
  }
  let semantic = classifySemanticText({ promptText: semanticInput.replace(/\r\n?/g, '\n'), targetFile });
  // "no changes, publish it. Only after I approve.": the masked words held the order back, so the prompt is read whole.
  if (semantic.publication && semanticInput !== original && publicationScope(original).prohibited && !publicationScope(semanticInput).prohibited) {
    semantic = classifySemanticText({ promptText: original.replace(/\r\n?/g, '\n'), targetFile });
  }
  const actions = spans.flatMap((span, spanIndex) => {
    const text = foldIntent(span.raw);
    // Categories are independent obligations, not mutually exclusive labels. Keep
    // pending actions in the inventory even though no predicate or permission is proven.
    const categories = [
      ['publication', /\b(?:publish|npm publish|phat hanh)\b/],
      ['git', /\bgit\s+(?:push|commit|tag|reset|clean|merge|rebase)\b|\b(?:commit|tag|push)(?:\/(?:commit|tag|publish|push))+\b/],
      ['runtime', /\b(?:restart|deploy|redeploy)\b/],
      ['source', /\b(?:implement|fix|repair|modify|edit|sua|refactor|apply)\b/],
      ['verification', /\b(?:verify|test|rerun|confirm|validate)\b/],
    ].filter(([, pattern]) => pattern.test(text)).map(([category]) => category);
    const sourceTarget = sourcePathIn(span.raw);
    return categories.map(category => {
      const permittedBySemantic = category === 'publication' ? semantic.publication === true
        : category === 'git' || category === 'runtime' ? Boolean(semantic.operationGoal)
        : category === 'source' ? ['CODE_IMPLEMENTATION', 'MIXED', 'CONFIGURATION'].includes(semantic.taskKind) : true;
      return { spanIndex, category, target: category === 'source' ? sourceTarget || targetFile || null : semantic.operationGoal || null,
        condition: span.condition, authorization: 'not-evaluated',
        active: span.activation === 'eligible' && permittedBySemantic,
        explanation: span.activation === 'eligible' ? 'canonical classification of current owner prompt' : `${span.context}/${span.polarity}/${span.activation}` };
    });
  });
  const conditionalObligations = actions.filter(action => deferredSpans.has(spans[action.spanIndex])
    && ['publication', 'git', 'runtime', 'source'].includes(action.category))
    .map(action => ({ ...action, activation: 'pending' }));
  if (conditionalObligations.length) {
    semantic.conditionalObligations = conditionalObligations;
    if (semantic.taskKind === 'READ_ONLY') {
      delete semantic.statusReport;
      semantic.verificationOnly = true;
    }
  }
  return { engineVersion: SEMANTIC_ENGINE_VERSION, identity: { taskInstanceId, sessionId }, original, spans, actions, semantic };
}
const NEED_OR_FAILURE_CONDITION = /\b(?:needed|necessary|required|requires?|broken|fails?|failed|failing|failure|down|unhealthy|stale|missing|wrong|errors?|crash\w*|unavailable|not\s+(?:working|healthy|running|live|ok)|neu\s+(?:can|loi|hong|that bai|thieu|sai|chet)|khi\s+can|loi)\b|^unless\s+(?:healthy|ok|working|running|live)\b/;
const CONDITIONAL_RUNTIME_VERB = /\b(?:redeploy|deploy|restart|khoi dong lai|trien khai)\b/;
const CONDITIONAL_RUNTIME_EXCLUDED = /\b(?:publish|phat hanh|commit|push|tag|git|implement|fix|repair|edit|modify|sua)\b/;
const VERIFICATION_LEAD = /^[-*+\u2022>\d.)\s]*(?:(?:please|hay|vui long|now|also|first)\s+)*(?:verify|check|confirm|validate|inspect|kiem tra|xac nhan)\b/;
const PAST_RELEASE_SOURCE = 'release(?:\\s+\\S+)?\\s+(?:(?:(?:was|were|is|are|has been|have been|had been|just been)(?:\\s+already)?|already)\\s+(?:published|shipped|released|on npm|live|deployed|out)|da\\s+(?:publish|phat hanh|release|deploy))\\b';
const PAST_RELEASE_ITEM = new RegExp(`^(?:(?:please|just|now|also)\\s+)*(?:${PAST_RELEASE_SOURCE}|release(?:\\s+\\S+)?\\s+(?:(?:co the|may|might|could)\\b|da\\s+len\\b|(?:has|have)\\s+gone\\s+live\\b))`);
const PUBLISH_ORDER_NEGATOR = /\b(?:do not|don't|dont|never|without|not yet|no|not|avoid|skip|exclud\w*|forbid\w*|prohibit\w*|khong|chua)\b|--dry-run/;
const PUBLISH_ORDER_IMPERATIVE = /^(?:please\s+|just\s+|now\s+|also\s+)*(?:run|do|execute|perform|thuc hien|go|ship|publish|release|push|tag|commit|verify|make|cut|chay)\b/;
const PUBLISH_ORDER_HEADER = /prohibit|forbidden|out of scope|non-goal|scope control/;
function defectRepairBranches(text) {
  return remember('defectRepairBranches', text, '', () => defectRepairBranchesPass(text));
}
function defectRepairBranchesPass(text) {
  return [...text.matchAll(/(?:^|\n|\.\s+)[ \t]*(?:(?:[-*]|\d+[.)])\s*)?((?:neu\s+(?:gap|phat hien|tim thay|co)|if\b)[^.!?]*(?:\.(?!\w)|$))/g)]
    .map((match) => match[1])
    .filter((branch) => !/\n\s*\n/.test(branch)
      && /^(?:neu\s+(?:gap|phat hien|tim thay|co)\s+(?:bug|loi)|if\s+[^,\n]*(?:bug|defect|error)\b)/.test(branch)
      && /\b(?:sua|fix|repair)\b/.test(branch));
}

const REVOCATION_ITEM = /\b(?:thu hoi|revoke\w*|rescind\w*|withdraw\w*)\b[^.;\n]*\b(?:deploy|redeploy|publish|publication|release|trien khai|phat hanh)\b/;
// deploy words prohibit only as a direct ban ("do not deploy"), never as an object inside other prose.
const DIRECT_DEPLOY_BAN = /^(?:(?:please|hay|vui long)\s+)*(?:do not|don't|dont|never|khong|must not)\s+(?:npm\s+)?(?:re-?deploy|deploy|trien khai)\b/;
const GATE_QUOTE = /\b(?:prohibits? publication|publication blocked|ukit completion gate|ukit publication)\b|\b(?:bi bao|bao rang|reports?|reported|says?|said|message|thong bao)\b[^.;\n]*\b(?:prohibit\w*|blocked|chan|cam)\b/;
const GATE_ANCHOR = /\b(?:ukit|gates?|hooks?|logs?)\b|`/;
const CONTINUATION_NEGATION = /\b(?:do not|don't|dont|never|khong|chua)\s+(?:\w+\s+){0,2}?(?:dung|stop|end|finish|halt|ngung|ket thuc|quit|exit)\b/;
const PURPOSE_SCOPE = /\b(?:chi de|only to|just to|only for)\b/;
const CONDITION_LEAD = /\b(?:neu|if|khi|unless|in case|truong hop)\b/;
const NAME_STOP = new Set(['the', 'a', 'an', 'to', 'on', 'npm', 'if', 'khi', 'neu', 'again', 'now', 'production', 'prod', 'staging', 'artifact', 'image', 'build', 'candidate', 'lai', 'len', 'vao', 'nua', 'qua', 'via', 'tu', 'from', 'with', 'voi', 'any', 'moi', 'khac', 'other', 'another', 'nay', 'package', 'version', 'release', 'publish', 'sau', 'truoc', 'before', 'after', 'while', 'until', 'tren', 'cho', 'khong', 'not', 'and', 'or', 'anything', 'yet', 'this', 'that', 'today', 'packages', 'everything', 'nothing', 'something', 'it', 'them']);
function authorizedSubjects(promptText) {
  const out = new Set();
  const raw = String(promptText).normalize('NFC').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const item of raw.split(/[;\n,]|\.\s+/)) {
    if (PUBLISH_ORDER_NEGATOR.test(item.toLowerCase())) continue;
    for (const m of item.matchAll(/\b(?:[Tt]rien khai|[Dd]eploy|[Rr]edeploy|[Rr]elease|[Pp]hat hanh|[Pp]ublish)\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{2,})/g)) {
      const name = m[1].toLowerCase();
      if (!NAME_STOP.has(name)) out.add(name);
    }
  }
  return out;
}
// Returns null (fail closed: a direct in-scope prohibition) or a non-prohibiting verdict.
function properNames(promptText) {
  const raw = String(promptText).normalize('NFC').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const out = new Set();
  for (const m of raw.matchAll(/(?=[A-Z])(?<=[^\s.!?;:\n*#>\-\d)][ \t]+)([A-Z][A-Za-z0-9_-]{2,})\b/g)) out.add(m[1].toLowerCase());
  return out;
}
const GATE_LEAD = /\b(?:bi bao|bao rang|reports?|reported|says?|said|shows?|showed|message|thong bao|log|logs|gate|gates|hook|hooks)\b/;
// "khi chưa có lệnh thì không phát hành": what is missing is the owner's word itself, so the ban holds now.
// "nếu QA chưa duyệt", "nếu chưa được duyệt" may be met already: those stay conditions.
const NO_GO_AHEAD_YET = /(?:^|\b(?:khi|luc|neu|ma|vi|do|con)\s+)(?:(?:(?:anh|toi|minh|sep|owner)\s+)?(?:chua|khong)\s+(?:(?:co|duoc|nhan|ra|cho)\s+){0,2}(?:lenh|phep|cho phep|yeu cau|su dong y|su cho phep)|(?:anh|toi|minh|sep|owner)\s+(?:chua|khong)\s+(?:dong y|xac nhan|duyet)|(?:chua|khong)\s+duoc\s+(?:anh|toi|minh|sep|owner)\s+(?:dong y|xac nhan|duyet))\b.*\b(?:khong|chua|cam)\b/;
function classifyProhibitionItem(item, authorized, proper) {
  const strongGate = /\b(?:prohibits? publication|publication blocked|ukit completion gate)\b/.test(item);
  const quotedGate = GATE_QUOTE.test(item) && (item.includes('`') || GATE_LEAD.test(item)) && (strongGate || GATE_ANCHOR.test(item));
  if (quotedGate) return { scope: 'quoted', conditional: false };
  if (CONTINUATION_NEGATION.test(item)) {
    // A continuation clause only neutralises itself; a publish ban in a sibling clause survives.
    const rest = item.split(/\s*(?:,|\bva\b|\band\b)\s*/).filter((part) => !CONTINUATION_NEGATION.test(part)).join(' ');
    if (!(PUBLISH_ORDER_NEGATOR.test(rest) && /\b(?:release|publish|publication|deploy)\b/.test(rest))) return { scope: 'continuation', conditional: false };
    item = rest;
  }
  const neg = PUBLISH_ORDER_NEGATOR.exec(item);
  const lead = CONDITION_LEAD.exec(item);
  if (neg && lead && lead.index < neg.index && !NO_GO_AHEAD_YET.test(item)) return { scope: 'workspace', conditional: true };
  if (PURPOSE_SCOPE.test(item) || /\b(?:truoc khi|cho den khi|cho toi khi|until|before|while)\b/.test(item)) return { scope: 'workspace', conditional: true };
  const target = item.match(/\b(?:npm\s+publish|publish|release|deploy|redeploy|trien khai|phat hanh)\s+(?:the\s+)?([a-z][a-z0-9_-]{2,})\b/)?.[1];
  if (target && !NAME_STOP.has(target) && authorized.size && !authorized.has(target) && proper.has(target)) return { scope: 'other', conditional: false };
  return null;
}

const scopeMemo = new Map();
// The ban written after its subject ("publish là cấm", "npm publish is banned"): it used to read as an order.
const POSTFIX_BAN = /(?<!\b(?:why|whether|if|when|vi sao|tai sao|neu)\s+(?:the\s+)?)\b(?:npm\s+)?(?:publish|publishing|publication|release|phat hanh|xuat ban)(?:\s+(?:(?:len|to)\s+)?npm)?\s+(?:(?:is|are|remains?)\s+(?:(?:still|currently|now|strictly)\s+)?(?:banned|disallowed|off[- ]limits)\b|(?:(?:hien|van|con|dang|tuyet doi)\s+)*(?:(?:(?:la|thi)\s+)?bi|la|thi)\s+cam\b(?!\s+on\b))|(?<!\b(?:why|whether|if|when|says?|said|that)\s+)\b(?:publishing|releasing)\s+(?:is|remains)\s+(?:(?:still|currently|now|strictly)\s+)?(?:forbidden|prohibited|not allowed)\b(?!\s+on\b)/g;
// "add a --dry-run flag to publish": the flag itself is what gets worked on. Any other word before it keeps the limit.
const DRY_RUN_WORKED_ON = /(\b(?:add|implement|support|fix|repair|document|remove|rename|them|sua|viet|ho tro|bo sung|xoa)\s+(?:(?:the|a|an|co|tuy chon)\s+)?)--dry-run\b(?!\s+(?:when|if|while|khi|only|thoi)\b)/g;
// "release is on hold", "publish must wait", "abort the release": a whole clause that puts the release off.
const HELD_RELEASE = /((?:^|[.;,\n])[ \t]*(?:(?:please|ok|so|but|and|then|now)[ \t]+)*)(?:(?:the[ \t]+|this[ \t]+)?(?:npm[ \t]+)?(?:publish|publishing|release)[ \t]+(?:(?:must|has[ \t]+to|should|can)[ \t]+wait|waits|(?:is|stays|remains)[ \t]+(?:(?:still|now|currently)[ \t]+)?(?:on[ \t]+hold|paused|cancell?ed|postponed|frozen|suspended|blocked|delayed|called[ \t]+off))(?:[ \t]+for[ \t]+(?:me|now|today|my[ \t]+(?:ok|approval|go[- ]ahead)))?|(?:hold|pause|abort|cancel|postpone|suspend|freeze|delay)[ \t]+(?:the[ \t]+|this[ \t]+)?(?:npm[ \t]+)?(?:publish|publishing|release)(?:[ \t]+(?:for[ \t]+now|today))?)(?=[ \t]*(?:$|[.;,!\n]))/g;
// "publish it after I approve", "publish later", "publish sau khi anh duyệt": the owner's own yes or another day comes
// first. A condition on the work ("after the tests pass", "sau khi test xanh") stays an order.
const OWNER_APPROVES = '(?:approve[sd]?|ok(?:ay)?(?:\'?d|s)?|confirm(?:s|ed)?|says?|tells?[ \\t]+you|agree[sd]?|allow|signs?[ \\t]+(?:it[ \\t]+)?off|signed[ \\t]+(?:it[ \\t]+)?off|review(?:s|ed)?|test(?:ed)?|check(?![a-z])|checked[ \\t]+it|look(?:ed)?[ \\t]+at'
  + '|have[ \\t]+(?:approved|reviewed|checked|confirmed|tested|looked)|gives?[ \\t]+(?:you[ \\t]+)?(?:the[ \\t]+|my[ \\t]+|an?[ \\t]+)?(?:ok|okay|go(?![a-z])|go[- ]ahead|approval|green[ \\t]+light|word))(?![a-z])';
// "when I tested it locally it worked", "when I check npm view it still says 5.4.0": a report of what was seen, not
// an approval to wait for, so the order stands.
// What the owner has yet to confirm, approve or say is waited for whatever follows it. So is a check or a review still
// to be made, unless the words show what is still seen ("when I check npm view it still says 5.4.0").
const OWNER_STILL_TO = '(?:\'ve|[ \\t]+have)?[ \\t]+(?:(?:explicitly|first)[ \\t]+)?(?:'
  + '(?:confirm(?:s|ed)?|approve[sd]?|tells?|told|said|signs?[ \\t]+(?:it[ \\t]+)?off|signed|says?(?![ \\t]+(?!so\\b|go\\b)[\\w.-]+[ \\t]+i[ \\t]+mean\\b))(?![a-z])'
  + '|(?:checks?|reviews?|(?<=(?:have|\'ve)[ \\t]+)(?:checked|reviewed))(?![a-z])(?![^.;,\\n]{0,80}?\\bstill[ \\t]+(?:says?|shows?|see|lists?|returns?)\\b))';
const OWNER_REPORTS = '[^.;,\\n]{0,80}?\\b(?:(?:it|they|there|everything|nothing|npm[ \\t]+view|the[ \\t]+[\\w-]+)[ \\t]+(?:still[ \\t]+[a-z]|(?:was|were|wasn\'t|worked|passed|failed|broke|said|showed|returned|gave|got|didn\'t|did[ \\t]+not|couldn\'t)\\b)|i[ \\t]+(?:still[ \\t]+[a-z]|mean\\b|have[ \\t]+no\\b|(?:found|saw)[ \\t]+no(?:thing)?\\b))';
const DEFERRED_RELEASE = new RegExp('((?:^|[.;,\\n]|\\b(?:and|then|but|roi|va|nhung|thi)\\b)[ \\t]*(?:(?:please|ok|so|just|then|only|hay|cu|you can)[ \\t]+){0,4})'
  + '(?:(?:npm[ \\t]+)?(?:publish|release|ship)|phat hanh|xuat ban|day(?=[ \\t]+len[ \\t]+npm\\b))'
  + '(?:[ \\t]+(?:it|this|that|the (?:package|release|new version)|(?:len|to) npm|npm|ban (?:nay|moi)|v?\\d[\\w.-]*))*'
  + '(?:(?:[ \\t]*,)?[ \\t]*(?:(?:but|and)[ \\t]+)?(?:(?:only[ \\t]+)?(?:after|once|when|whenever|if)[ \\t]+(?:i|the[ \\t]+owner)(?!(?!' + OWNER_STILL_TO + ')' + OWNER_REPORTS + ')(?:(?:\'ve|[ \\t]+have)?[ \\t]+(?:(?:explicitly|first)[ \\t]+)?' + OWNER_APPROVES + '|(?:\'m|[ \\t]+am|[ \\t]+get|[ \\t]+come)[ \\t]+back(?![a-z]))' + '[^.;,!?\\n]*'
  + '|(?:only[ \\t]+)?(?:with|after)[ \\t]+my[ \\t]+(?:approval|ok|okay|permission|review|sign-?off|go-?ahead)\\b'
  + '|(?:after[ \\t]+asking|(?:after[ \\t]+)?checking[ \\t]+with)[ \\t]+me\\b|(?:ask|check[ \\t]+with)[ \\t]+me[ \\t]+(?:before\\b|first\\b(?![ \\t]+(?:if|when)\\b))|wait[ \\t]+for[ \\t]+me\\b'
  + '|(?:sau[ \\t]+khi|khi(?:[ \\t]+nao)?)[ \\t]+(?:anh|toi|minh)[ \\t]+(?:duyet|ok|dong y|bao|noi|cho phep|xac nhan)\\b[^.;,\\n]*'
  + '|(?:(?:later(?![ \\t]+(?:today|tonight|this))|tomorrow(?:[ \\t]+(?:morning|afternoon))?|next[ \\t]+(?:week|month|sprint)|on[ \\t]+(?:mon|tues|wednes|thurs|fri|satur|sun)day'
  + '|(?:de[ \\t]+)?sau(?:[ \\t]+(?:nhe|nha|di|nay))?|(?:vao[ \\t]+)?(?:ngay[ \\t]+mai|(?:tuan|thang)[ \\t]+(?:sau|toi))|de[ \\t]+mai|thi[ \\t]+thoi|not[ \\t]+(?:yet|now))(?=[ \\t]*(?:$|[.;!?)\\n]|,[ \\t]*(?:gio[ \\t]+)?chua\\b)))))', 'g');
// "leave publishing to me", "để anh tự publish": the owner keeps that step.
const OWNER_KEEPS_RELEASE = /\b(?:(?:leave|keep)\s+(?:the\s+)?(?:npm\s+)?(?:publish|publishing|release)(?:\s+(?:step|part))?\s+(?:to|for)\s+(?:me|us)\b|i(?:'ll| will)\s+(?:do\s+(?:the\s+)?(?:npm\s+)?publish(?:ing)?|publish(?:\s+it)?)\s+myself\b(?![ \t]*\?)|publishing\s+is\s+on\s+me\b|(?:npm\s+)?publish(?:ing)?\s+is\s+off\s+the\s+table\b|refrain\s+from\s+(?:npm\s+)?publishing\b|(?:don't|do not)\s+bother\s+publishing\b|skip\s+npm(?=\s*(?:$|[.;,!\n]))|(?<=(?:^|[.;,!\n])\s*(?:thoi\s+|cu\s+)?)khoi\s+(?:can\s+)?(?:npm\s+)?(?:publish|release|phat hanh)\b|de\s+(?:anh|toi|minh)\s+tu\s+(?:npm\s+)?(?:publish|release)\b(?!\s+thi\b)|(?<!\b(?:hom qua|lan truoc|truoc do)\s)(?:anh|toi)\s+(?:se\s+)?tu\s+(?:npm\s+)?publish\b(?!\s+thi\b)(?![^.;,\n]{0,80}\b(?:roi|ban cu)\b)|(?:npm\s+)?publish(?:\s+thi)?\s+de\s+(?:anh|toi|minh)\s+(?:tu\s+)?lam\b)/g;
// "publish it. Wait, not yet.", "publish it, actually no, don't": the order is taken back at the end of the prompt.
const RELEASE_TAKEN_BACK = /(\b(?:publish|release)\b[^\n]{0,80}?)(?:[.,;!?…]|\s-)[ \t]*(?:(?:actually|wait|no|never ?mind|scratch that)[ \t,.!-]+)*(?:don't|do not|not yet)[ \t.!]*$/;
// "chờ anh duyệt rồi publish", "để anh publish", "let me publish": the owner's step governs the publish, same clause.
const OWNER_HOLDS_PUBLISH = new RegExp('(?<!\\b(?:khong can|khoi|khong phai|da|no need to|without) )(?:'
  + '\\b(?:doi|cho) (?:anh|toi|minh|sep|owner) (?:(?:xem|duyet|test|check|review|kiem tra|xac nhan|confirm|ok|gat|dong y)(?: (?:xong|da|ok))? )?(?:roi )?(?:moi )?'
  + '|\\b(?:hoi|bao) (?:anh|toi|sep) (?:roi )?moi '
  + '|\\b(?:ngay mai|mai|(?:tuan|thang) (?:sau|toi)) (?:moi|hay) '
  + '|(?<=(?:^|[.;,!\\n]) ?)(?:doi|cho) (?:duyet|xac nhan) (?:xong )?(?:roi )?(?:moi )?'
  + '|\\b(?:gui|de) (?:anh|toi|sep) (?:(?:xem|duyet|test|check|review|kiem tra)(?: (?:xong|da|tay|lai))? )(?:roi )?(?:moi )?'
  + '|\\b(?:anh|toi|sep) (?:duyet|ok|dong y) moi '
  + '|\\bhoi (?:anh|toi|sep) truoc khi '
  + '|\\bask me before (?:do the )?'
  + ')(?:npm )?(?:publish(?:ing)?|release|phat hanh)\\b(?! thi\\b)'
  + '|(?<=(?:^|[.;,!\\n]|\\b(?:and|then|but)) ?(?:(?:ok|please|no|wait|thoi|cu) )?)let me (?:do the )?(?:npm )?(?:publish(?:ing)?(?: it)?|release)'
  + '(?= *(?:$|[.;,!\\n])| (?:this|that|the (?:package|new version|release)|(?:to|len) npm|npm|myself|manually|first|v?\\d)\\b)'
  + '|(?<=(?:^|[.;,!\\n]|\\b(?:roi|con|thi|xong|va|nhung)) ?)de (?:anh|toi|minh) (?:tu )?(?:lo (?:phan )?)?(?:npm )?(?:publish|release|phat hanh)'
  + '(?= *(?:$|[.;,!\\n?])| (?:npm|(?:to|len) npm|ban (?:moi|nay)|package|nhe|nha|di|sau|tay|lam|v?\\d)\\b)'
  + '|\\b(?:wait for my (?:ok|okay|approval|go-?ahead) |(?:ask|check with) me )before (?:you )?(?:npm )?(?:publish(?:ing)?|releas(?:e|ing))\\b'
  + '|\\bhold (?:the )?(?:release|publish) (?:until|till)\\b'
  + '|\\b(?:truoc khi (?:npm )?(?:publish|release) (?:thi |phai )*hoi (?:anh|toi|sep)\\b|(?:phan )?publish (?:thi )?(?:de (?:anh|toi)|anh lo)(?= *(?:$|[.;,!\\n])))', 'g');
// "let me publish" and "de anh publish" with nothing that names a package may be a feature of the product under
// work ("let me publish this page as a draft"): there the words are no hold.
const NAMES_THE_PACKAGE = /^ *(?:(?:to|len) )?(?:npm\b|package\b|ban (?:moi|nay)\b|v?\d)|^ (?:the )?(?:package|new version|release)\b(?! of\b)/;
const PRODUCT_NOUN = /\b(?:(?:page|post|draft|article|blog|cms|button|editor|content|form|report|dashboard)s?|nhap|nut|bai viet|trang|man hinh)\b/;
// After an order to repair something, a publish that names nothing is the release itself ("fix the button, let me publish").
const REPAIR_ORDER = /(?:^|[.;,!\n]|\bcon ban)[ \t]*(?:(?:please|just|em|ban) )?(?:fix|update|sua)\b/;
const NOTHING_NAMED = /^(?: (?:it|myself|manually))*[ \t]*(?:$|[.;,!\n])/;
const ownerHolds = (all, ...args) => (/^(?:let me|de (?:anh|toi|minh))\b/.test(all) && !/\bnpm\b/.test(all)
  && !NAMES_THE_PACKAGE.test(args.at(-1).slice(args.at(-2) + all.length, args.at(-2) + all.length + 20))
  && PRODUCT_NOUN.test(args.at(-1))
  && !(REPAIR_ORDER.test(args.at(-1)) && NOTHING_NAMED.test(args.at(-1).slice(args.at(-2) + all.length, args.at(-2) + all.length + 40)))
  ? all : 'do not publish');
const takeBack = (all, kept) => {
  const before = all.replace(/[ ,\t.!-]*(?:don't|do not|not yet)[ \t.!]*$/, '');
  return /\b(?:if|when|unless|neu|otherwise)\b[^.;\n]{0,60}$/.test(before) || /[.!] [^.!?]*\?$/.test(before.trimEnd()) || /[.!] [^.!?]*\?[ \t]*(?:don't|do not|not yet)[ \t.!]*$/.test(all) ? all : `do not ${kept}. do not publish`;
};
// "publish it; if CI is red, cancel the release" is an order with a condition.
const holdBack = (all, lead, ...args) => (/(?:^_|[.;:,\n]|\s(?:but|and|nhung|va)\s)\s*(?:(?:but|and|only|nhung|va)\s+)*(?:if|when|whenever|unless|once|in case|should|neu|khi)\s[^.;\n]*$/.test(`_${args.at(-1).slice(Math.max(0, args.at(-2) + lead.length - 200), args.at(-2) + lead.length)}`) ? all : `${lead}do not publish`);
// "… when I say so. OK now publish it", "… Anh duyệt rồi, publish đi": the later order lifts the deferral.
const LATER_ORDER = /[.!?;\n][ \t]*(?:(?:ok|okay|so|alright)[ ,]+)?(?:(?:(?:i approve[d]?|approved|anh (?:da )?duyet(?: roi)?)[ ,]+(?:(?:now|gio)[ ,]+)?(?:npm )?(?:publish|release)(?: it)?(?: di| now| luon)?)|(?:(?:now|gio)[ ,]+(?:npm )?(?:publish|release)(?: it)?|(?:npm )?(?:publish|release)(?: it)? (?:now|di|luon)))[ \t]*(?=[.!]|$)/;
const PRODUCT_SENTENCE = /\b(?:users?|people|they|customers|can|could|nguoi dung|co the)\b[^.;!?\n]*$/;
const holdUnlessLater = (all, lead, ...args) => (LATER_ORDER.test(args.at(-1).slice(args.at(-2) + all.length, args.at(-2) + all.length + 2000))
  || (/^\s*(?:and|va)\b/.test(lead) && PRODUCT_SENTENCE.test(args.at(-1).slice(Math.max(0, args.at(-2) - 120), args.at(-2))))
  ? all : holdBack(all, lead, ...args));
const BAN_LIFTED = /\b(?:npm\s+)?(?:publish|release|phat hanh|xuat ban)\s+(?:khong|het|chua)\s+(?:con\s+|he\s+)?bi\s+cam\b/g;
// Bans that open their clause without "không" or "do not": "dừng phát hành", "tạm thời dung phat hanh" (typed without
// accents, where "dung ban phat hanh moi" uses a release), "chưa được phát hành" with no subject, "stop publishing".
const RELEASE_VERB = '(?:(?:npm )?(?:publish|release)|phat hanh|xuat ban)\\b';
const OPENING_BAN = new RegExp('((?:^|[.;:,(\\n]|\\b(?:nhung|va|roi|thi|ma|chu|xong)\\b)[ \\t]*(?:(?:[-*+•]|\\d+[.)])[ \\t]*)?'
  + '(?:(?:anh|toi|em|minh|sep|chu|owner)\\s+(?:(?:da|vua|co)\\s+)?(?:bao|dan|noi|yeu cau)\\s+(?:(?:roi|la|rang)\\s+)*)?'
  + '(?:(?:tam thoi|hien tai|hien gio|hien nay|bay gio|luc nay|hom nay|tu (?:nay|gio|bay gio|hom nay)|truoc mat|tuyet doi|thoi|nho|hay|gio|nay|(?:em|ban)(?= dung))\\s+)*)'
  + `(?:(?:tam\\s+)?(?:dung|ngung)\\s+(?:(?:co(?:\\s+ma)?|ngay|viec|ngay viec|lai viec|voi|(?:de\\s+(?:agent|ai|no|em|may)\\s+)?tu(?:\\s+(?:y|dong))?|de\\s+(?:agent|ai|no|em|may))\\s+)?(?=${RELEASE_VERB})|chua\\s+duoc\\s+(?=${RELEASE_VERB}(?!\\s+tren\\b))|(?:phien\\s+)?ban nay\\s+chua\\s+duoc\\s+(?=${RELEASE_VERB}\\s+(?:nhe|nha)\\b)`
  + '|(?:(?:please|just)\\s+)?(?:stop|no|pause|halt|cease|hold off(?: on)?)\\s+(?:(?:any|all|the)\\s+)?(?:publishing|releasing|(?<=no )releases|publications?)\\b(?=\\s*(?:$|[.;,!\\n]|(?:for|until|now|today|yet|please|to npm|anything)\\b)))', 'g');
const ORDERED_AFTER_ALL = new RegExp(`[,.;]\\s*(?:(?:thi|nen|hay|gio)\\s+)*${RELEASE_VERB}(?:\\s+[^\\s,.;]+){0,4}?\\s+(?:di|ngay|luon|now)\\b|\\broi\\s+(?:(?:thi|hay)\\s+)*${RELEASE_VERB}(?:\\s+[^\\s,.;]+){0,4}?\\s+(?:di|ngay|luon)\\b`);
// Where the last order of a line starts, -1 without one.
function lastOrderIn(line) {
  const every = new RegExp(ORDERED_AFTER_ALL.source, 'g');
  let last = -1;
  for (let found = every.exec(line); found; found = every.exec(line)) { last = found.index; every.lastIndex = last + 1; }
  return last;
}
function openingBans(text) {
  // A pasted line can hold thousands of openings, so what follows and what precedes them is read once, not per opening.
  const positions = (pattern) => [...text.matchAll(pattern)].map((m) => m.index);
  const stops = positions(/[.;\n?]/g);
  const breaks = positions(/[.;\n]/g);
  const conditions = positions(/\b(?:neu|if|truong hop)\b/g);
  let stop = 0; let past = 0; let condition = 0;
  let lineEnd = -1; let lastOrder = -1;
  return text.replace(OPENING_BAN, (all, lead, offset) => {
    const end = offset + all.length;
    while (stop < stops.length && stops[stop] < end) stop += 1;
    while (past < breaks.length && breaks[past] < offset) past += 1;
    while (condition < conditions.length && conditions[condition] < offset) condition += 1;
    if (end > lineEnd) {
      const newline = text.indexOf('\n', end);
      lineEnd = newline < 0 ? text.length : newline;
      const found = lastOrderIn(text.slice(end, lineEnd));
      lastOrder = found < 0 ? -1 : end + found;
    }
    // a question, an order that follows it, "nếu test hỏng, dừng phát hành": none of them forbids the release now
    const sentenceStart = past ? breaks[past - 1] + 1 : 0;
    if (text[stops[stop]] === '?' || lastOrder >= end || (/^,/.test(lead) && condition > 0 && conditions[condition - 1] >= sentenceStart)) return all;
    return `${lead}${/(?:ing|releases|publications?)$/.test(all) ? 'do not publish' : 'khong '}`;
  });
}
// "cấm publish", "khoan phát hành" opening a clause; a question or "bị cấm publish" is none.
const PLAIN_BAN = /((?:^|[.;,\n]|\b(?:nhung|va|roi)\b)[ \t]*)(?:(?:nghiem )?cam(?: tuyet doi)?|khoan(?: hay)?)\s+(?=(?:npm\s+)?(?:publish|release|phat hanh|xuat ban)\b(?![^.;,\n]*\?))/g;
// Words that only look like a ban: a reminder ("do not forget to publish"), an idiom ("never mind, publish it"), an
// order not to stop and ask ("publish without asking"). They are removed before any negation is read.
const IDLE_NEGATION = /\b(?:(?:khong|chang) (?:can|phai)(?: phai)? (?:cho|doi)|(?:do not|don't|dont)(?: need to)? wait|no need to wait)(?:\s+(?!(?:publish|release|phat|xuat|push|commit|npm|de)\b)[^\s,.;\n]+){0,5}(?=\s*(?:,|$|[.;\n]))|\bno (?:(?:more|other|known|open) )?(?:bugs?|errors?|issues?|failures?|problems?|changes?|release notes)(?: (?:left|found|needed|required|remain(?:s|ing)?))?(?=\s*,)|\b(?:do not|don't|dont) forget(?: to)?(?=\s+(?:publish|release|push|commit|npm)\b)|\b(?:khong|dung) (?:duoc )?quen(?=\s+(?:publish|release|push|commit|npm|phat hanh|xuat ban)\b)|\b(?:never ?mind|no problem|no worries|khong sao(?: ca)?|khong van de(?: gi)?)(?=\s*[,.;!])|\bwithout (?:asking|confirmation|confirming)(?: me)?(?: again| first)?\b|\bno need to (?:ask|confirm)(?: me)?(?: again| first)?\b|\b(?:khong|chang) (?:can|phai) (?:hoi|xac nhan)(?: lai)?(?: (?:anh|toi|minh|em|chi))?(?: lai| nua)?\b|\b(?:do not|don't|dont) (?:need to )?(?:ask|confirm)(?: me)?(?: again| first)?(?=\s*(?:$|[,.;!\n]))/g;
// "no changes, publish nothing", "don't wait, the release is cancelled": the opening goes only when every clause behind it
// is a plain order ("publish it", "release 5.2.97 to npm now") or plainly harmless; otherwise its "no" stays.
// "run the tests", "all green", "thanks": known to hold nothing back. "after I approve", "maybe later", "chờ anh duyệt" are not on the list.
const HARMLESS = /^\s*(?:(?:please|now|right away|asap|di|nhe|nha|luon|ngay)\s*|(?:(?:so|then|just|please|also|now|and|hay|thi|cu|roi|em|sau do)\s+)*(?:commit|push|build|merge|bump|run|rerun|test|fix|update|write|add|finish|complete|continue|clean up|sua|chay|kiem tra|cap nhat|viet|them|lam|hoan thanh|tiep tuc|thanks?|thank you|cam on|ok|okay|yes|go ahead|good job|great|(?:all|every|the)\s+(?:tests?|checks?|suites?)\s+(?:pass\w*|(?:is|are)\s+green|green)|(?:everything|all|it|ci)\s+(?:is\s+)?(?:fine|ok|green|done|good|ready)|no (?:questions|rush)|moi thu\s+(?:deu\s+)?(?:on|xong|xanh)|test\s+(?:da\s+)?xanh)\b.*)?$/;
const HOLDS_BACK = /\b(?:after|before|when\w*|while|until|till|unless|if|once|later|pending|subject|maybe|not|hold|wait\w*|approv\w*|yet|tomorrow|tonight|next|ask|confirm|first|prior|me|my|i|anh(?<!cam on anh)|toi|minh|chi(?<!cam on chi)|thi|khi|neu|sau(?! do\b)|truoc|chua|cho|doi|khoan|dung|duyet|mai|hoi|da(?! xanh))\b/;
const RELEASE_WORD = /\b(?:publish\w*|releas\w*|unpublish\w*|tag|npm|phat hanh|xuat ban)\b/;
const PLAIN_ORDER = new RegExp(`^\\s*(?:(?:so|then|just|please|also|now|go ahead|you can|and|to|let's|lets|hay|thi|cu|roi|em|sau do)\\s+)*(?:(?:commit|push|build|merge|bump)\\s+(?:it\\s+)?(?:and\\s+|va\\s+)?)?(?:tag|${RELEASE_VERB})(?:\\s+(?:it|this|that|now|today|right away|immediately|please|the|new|next|latest|version|package|build|patch|release|ban|moi|nay|do|luon|ngay|di|nhe|nha|giup|cho|anh|toi|minh|em|to|on|len|npm|npmjs|github|git|v?\\d[\\w.-]*))*\\s*$`);
const dropIdle = (text) => text.replace(IDLE_NEGATION, (all, ...args) => {
  if (!/^(?:no (?!need to (?:ask|confirm)|problem\b|worries)|(?:do not|don't|dont)(?: need to)? wait|(?:khong|chang) (?:can|phai)(?: phai)? (?:cho|doi))/.test(all)) return ' ';
  // all of the text behind it counts: "publish it.\n\nBut wait for my ok."; one too long to read keeps the "no"
  const rest = args.at(-1).slice(args.at(-2) + all.length, args.at(-2) + all.length + 4001);
  if (rest.length > 4000) return all;
  const clauses = rest.replace(IDLE_NEGATION, ' ').split(/[,;!?\n]|\.(?!\d)|\s-\s|\s(?:and|va|then|roi|but|nhung)\s/);
  return clauses.every((c) => PLAIN_ORDER.test(c) || (HARMLESS.test(c) && !HOLDS_BACK.test(c) && !RELEASE_WORD.test(c))) ? ' ' : all;
});
// "release without the changelog update": how to publish, not whether to.
const PUBLISH_MANNER = /((?:^|[.;,\n]|\band\b)[ \t]*(?:(?:please|just|now|then)\s+)*(?:npm\s+)?(?:publish|release)\b[^.;,\n]{0,60}?)\s+(?:with no|without)\b(?![^.;,\n]*\b(?:publish\w*|releas\w*|npm|not|forbidden|prohibit\w*|authorization|approval|permission|consent|owner|banned|disallowed|my (?:\w+ )?(?:ok|okay|go-?ahead|sign-?off|say-?so|word|review))\b)[^.;,\n]*/g;
// A trailing Vietnamese question particle ("publish lên npm chưa?", "release được không?") is not a ban.
const VI_ASKS = /(?<!\s)\s+(?:(?:duoc\s+|hay\s+)?(?:khong|chua|chu)(?=\s*\?)|duoc\s+(?:khong|chua)(?=\s*[.!]?$))|^((?:.*\s)?da\s.*(?<!\s))\s+chua(?=\s*[.!]?$)/;
// "bản trước chưa phát hành" says how an earlier version stands; it forbids nothing.
const UNRELEASED_STATUS = /^(?:cac |nhung )?(?:ban|phien ban|version|goi)(?: (?!nay\b)\S+){1,3}? (?:van |con )?chua (?:duoc )?(?:npm )?(?:publish|release|phat hanh|xuat ban)$/;
// "đừng commit rồi publish": one ban over both git and npm, unlike "không sửa config rồi phát hành".
const VI_RELEASE = /\b(?:(?<!\bchua duoc )(?<!\bda )(?<!\btrang thai )phat hanh(?<!\bchua phat hanh(?= tren\b))|xuat ban)\b/;
// "đừng phát hành", "không commit, push hay phát hành" ban the release; "không cần đợi, phát hành ngay" and "test không
// fail nữa và phát hành" negate something else. The nearest negation before the verb decides, and it reaches past a
// comma, "và" or "thì" only through a list of release steps.
const RELEASE_STEP = /^\s*(?:(?:duoc|nen|can|phai|co|the|tu y|tu|hay|voi|cho|phep)\s+)*(?:(?:git|npm)\s+)?(?:commit|push|merge|tag|deploy|publish|release|bump|build|dong goi|(?:doi|tang|sua|viet|update|cap nhat)\s+(?:version|phien ban|changelog)|day|trien khai|phat hanh|xuat ban|tao\s+(?:tag|release))\b(?!.*\bduoc\s*$)/;
const NEGATES_ELSE = /^\s*(?:(?:can|phai)\s+cho\b|(?:(?:can|phai|co|con)\s+)?(?:doi|cho(?!\s*$|\s+(?:phep|\S+\s+(?:phat hanh|xuat ban)))|hoi|loi|bug|van de|bao)\b)|^(?!\s*nghi\b).*\S\s+\S+\s+nen\s*$/;
// "phát hành thì không nhé", "phát hành chưa được phép"; the "không" of "phát hành bản sửa lỗi không lưu được" describes the bug
const NEGATED_AFTER = /^(?:\s+[^\s,]+){0,4}?\s+(?:thi\s+(?:la\s+)?(?:khong|chua)(?:\s+(?:duoc|phep|nen|voi))*|(?:khong|chua)\s+(?:duoc\s+phep|nen|phep)|la\s+khong\s+(?:duoc|nen)|(?=khong\s)(?:(?<=\b(?:nay|do|kia)\s+)|(?<!\b(?:sua|va|fix)\s+loi\s+\S+(?:\s+\S+){0,2}\s+))khong\s+duoc(?=\s+(?:nhe|nha|dau)\b))(?:\s+(?:nhe|nha|dau|a))*\s*$/;
const EDIT_STEP = /^\s*(?:(?:duoc|nen|tu y|tu)\s+)*(?:sua|edit|fix)(?:\s+(?:code|file|source|gi))?\s*$/;
const GO_AHEAD = /^(?:\s+\S+){0,3}?\s+(?:ngay|luon|di)\b/; // "không build, phát hành ngay" drops the build only
function bansViRelease(before, item) {
  const verb = VI_RELEASE.exec(item);
  if (!verb) return false;
  const rest = item.slice(verb.index + verb[0].length);
  if (/^\s+thi\b/.test(rest) && VI_RELEASE.test(rest)) return bansViRelease('', rest); // "chưa phát hành thì phát hành đi"
  const lead = before + item.slice(0, verb.index);
  let from = -1;
  for (const m of lead.matchAll(new RegExp(PUBLISH_ORDER_NEGATOR.source, 'g'))) from = m.index + m[0].length;
  if (from < 0) return NEGATED_AFTER.test(rest);
  const parts = lead.slice(from).split(/,|\bva\b|\bthi\b/);
  const last = parts.pop();
  if (!parts.length) return !NEGATES_ELSE.test(last);
  if (NEGATED_AFTER.test(rest)) return true;
  // "không sửa, commit, phát hành" lists what is off limits; "không sửa nữa, phát hành đi" is done with the edits
  const orderAfterEdits = parts.length === 1 && /^\s*hay\s*$/.test(last); // "khong sua, hay phat hanh"
  if (EDIT_STEP.test(parts[0]) && !orderAfterEdits && !GO_AHEAD.test(rest) && (parts.length > 1 || RELEASE_STEP.test(last) || /^\s*(?:hay|hoac)\b/.test(last) || /^\s+gi\b/.test(rest))) parts.shift();
  return !(!last.trim() && GO_AHEAD.test(rest)) && parts.every((part) => !part.trim() || RELEASE_STEP.test(part));
}
const BAN_GOES_ON = /(\bkhong (?:duoc |nen )?(?:git )?(?:commit|push|merge|tag|deploy)\b(?:\s+(?!roi\b|sau do\b)[\w.-]+){0,3})\s+(?:roi|sau do)\s+(?=(?:npm )?(?:publish|release|phat hanh|xuat ban)\b)/g;
export function publicationScope(promptText = '') {
  return memoCloned(scopeMemo, String(promptText), () => publicationScopeUncached(promptText));
}
// The words in this order within one comma-free stretch. One forward pass: the same test written as
// `A[^,]*B[^,]*C` rescans the clause from every A and freezes on a long pasted one.
const NOT_YET = /\b(?:do not|don't|must not|not yet)\b/g;
const MUST_NOT_YET = /\b(?:must not|not yet)\b/g;
const PUBLISH_WORD = /\b(?:publish|publication|release)\b/g;
const UNTIL_WORD = /\b(?:while|until|before)\b/g;
function inOrder(text, ...words) {
  return text.split(',').some((part) => {
    let at = 0;
    return words.every((word) => {
      word.lastIndex = at;
      const found = word.test(part);
      at = word.lastIndex;
      return found;
    });
  });
}

function publicationScopeUncached(promptText = '') {
  let plain = squeezeRuns(promptText).normalize('NFC')
    .replace(/((?:^|[.;,\n])[ \t]*(?:đừng|không|chớ|khỏi)(?!\p{L})[^.;,\n]*),\s*hãy(?=\s+(?:npm|publish|release|commit|push|phát|xuất))/giu, '$1.') // "đừng sửa code, hãy phát hành": two orders
    .replace(/\bdùng\b/giu, 'su dung').replace(/đừng|(?<!\p{L})chớ(?!\p{L})/giu, 'khong').replace(/đúng(?=\s+(?:npm|publish|release|phát|xuất))/giu, 'chuan')
    .replace(/(?=dung)(?<=(?:^[ \t]*|[\n;.][^\S\n]*|\bnhung\s+|\bkhong (?:sao(?: ca)?|van de(?: gi)?|can hoi(?: lai)?)\s*,\s*)(?:(?:[-*+•]|\d+[.)])[ \t]*)?)dung(?=\s+(?:publish|release|npm|git|run|fix|repair|sua)\b)/gi, 'khong')
    .replace(/(\bban )dung(?= (?:npm )?(?:publish|release)\b[^.;\n]*\bduoc khong\b)/gi, '$1khong')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[^]*?```|~~~[^]*?~~~/g, '').replace(/^[ \t]*>.*$/gm, '')
    .replace(/[“"][^”"\n]*[”"]|‘[^’\n]*’/g, '')
    .replace(/\b(?:not a request to|khong phai yeu cau)\b[^.;\n]*(?=[.;\n]|$)/g, 'review')
    .replace(/^([ \t]*(?:(?:[-*+•]|\d+[.)])[ \t]*)?)(?:(?:hay|vui long|xin)\s+)+/gm, '$1')
    .replace(/\bout of scope\s*:[^.;\n]*/g, 'review')
    
    .replace(/^[^]*$/, dropIdle).replace(PUBLISH_MANNER, '$1').replace(BAN_LIFTED, 'review').replace(POSTFIX_BAN, 'do not publish').replace(DRY_RUN_WORKED_ON, '$1dry-run').replace(HELD_RELEASE, holdBack).replace(DEFERRED_RELEASE, holdUnlessLater).replace(OWNER_KEEPS_RELEASE, 'do not publish').replace(RELEASE_TAKEN_BACK, takeBack).replace(OWNER_HOLDS_PUBLISH, ownerHolds).replace(PLAIN_BAN, '$1do not ')
    .replace(/(?:^|(?<=[.;\n]))[^\S\n]*(?:to\s+[^.;\n]{0,80},\s*you can\s+|(?:the\s+)?reviewer\s+suggested\s*:)\s*[^.;\n]*(?=[.;\n]|$)/g, '');
  plain = openingBans(plain);
  let section = null;
  let review = false;
  let described = false;
  let reproduction = false;
  let exampleIndent = null;
  const lines = [];
  for (const line of plain.split('\n')) {
    if (!line.trim()) { lines.push(''); continue; }
    const label = line.replace(/^[\s#*\d.)-]+/, '').trim();
    const bullet = /^\s*(?:[-*+•]|\d+[.)]|[a-z][.)])\s+/.test(line);
    const execution = /^(?:(?:please|now|then)\s+)*(?:execute|perform|follow|run|thuc hien|chay)\b.*\b(?:steps?|workflow|process|instructions|cac buoc)\b/.test(label)
      || /^(?:instructions|commands|yeu cau)\s*:/.test(label);
    if (/^\s*\d+[.)]\s+release\b.*\b(?:bat buoc|mandatory)\b/.test(line)) { section = 'execute'; lines.push('instructions:'); continue; }
    if (execution) section = 'execute';
    else if (section === 'execute' && /:\s*$/.test(label)) section = 'execute';
    else if (/^(?:do not|prohibitions?|forbidden)\s*:\s*$/.test(label)) section = 'prohibit';
    else if (section === 'prohibit' && bullet) { lines.push(`do not ${label}`); continue; }
    else if (/^(?:distinguish|compare)(?:\s+between)?\s*:\s*$/.test(label)) { section = 'describe'; lines.push('review distinctions:'); continue; }
    else if (/\b(?:review|audit|inspect|checklist)\b.*:\s*$/.test(label)
      || (review && (/\b(?:steps?|usage|process|workflow)\s*:\s*$/.test(label)
        || /^\s*[a-z][.)]\s+[^\n]*:\s*$/.test(line)))) section = 'describe';
    if (/^(?:the\s+)?(?:docs?|documentation|manual|readme)\s+(?:says?|states?|shows?|describes?)\s*:/.test(label)) {
      lines.push('review described documentation');
      continue;
    }
    if (section === 'describe' && bullet && !execution) continue;
    if (!bullet && !/:\s*$/.test(label)) section = null;
    if (/\b(?:review|audit|read[_ -]*only)\b/.test(label)) review = true;
    if (/\b(?:false negatives?|findings|regression matrix|test matrix)\s*:\s*$/.test(label)
      || /^(?:exact\s+)?(?:(?:positive|negative)\s+)?reproductions\b[^:]*:\s*$/.test(label)) { section = 'describe'; lines.push('review described context'); continue; }
    if (label === 'reproduction:') { reproduction = true; continue; }
    if (reproduction) { reproduction = false; continue; }
    const indent = line.search(/\S/);
    if (exampleIndent !== null && indent > exampleIndent && bullet) continue;
    exampleIndent = null;
    if (/^(?:them (?:positive|negative) fixtures|nhung van nhan dung imperative that)\s*:/.test(label)) {
      exampleIndent = indent;
      continue;
    }
    if (/^\s*\d+[.)]\s+release\b.*—\s*(?:dieu kien|prerequisites)\b/.test(line)) continue;
    if (/\b(?:prompt|request|task)\b[^.;\n]*\b(?:prohibit\w*|cam)\b/.test(label)) { lines.push(`do not ${label}`); continue; }
    const example = /^(?:(?:cac|the)\s+)?(?:(?:positive|negative|test)\s+(?:cases?|inputs?|examples?|controls?)|examples?|inputs?|observed|actual|expected|bug report|confirm|historical (?:evidence|input)|vi du)\s*:|^required replay matrix\s*$/.test(label);
    if (example) { described = /:\s*$|^required replay matrix\s*$/.test(label); continue; }
    if (described && bullet) continue;
    if (!bullet) described = false;
    if (/^(?:input|observed|actual|expected|bug description|history|checklist)\s*:/.test(label)) continue;
    // Inspecting an operation names its subject, not an execution order. Keep later clauses active.
    if (/^(?:check|inspect|review|audit|compare)\s+git\b/.test(label)) {
      lines.push(line.replace(/^[^.;\n]*?(?=\s+(?:then|but|instead)\s+|\s+and\s+(?:run|execute|implement|modify|edit|fix|repair|publish)\b|[.;\n]|$)/, 'review subject'));
      continue;
    }
    lines.push(line);
  }
  const text = lines.join('\n');
  const authorized = authorizedSubjects(promptText);
  const proper = properNames(promptText);
  const prohibitions = [];
  let prohibitionBlock = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s+/.test(line);
    if (!bullet) prohibitionBlock = PUBLISH_ORDER_NEGATOR.test(line) && /:\s*$/.test(line);
    for (const clause of line.replace(BAN_GOES_ON, '$1 va ').split(/;|\.\s+|\bthen\b|\bbut\b|\binstead\b|\bnhung\b|\broi\b|\bsau do\b/)) {
      // A temporary restriction pending prerequisites is not a task-wide prohibition.
      // This classification does not authorize execution or establish those prerequisites.
      let negated = bullet && prohibitionBlock;
      let said = '';
      for (const raw of clause.split(/,|\band\b|\bor\b|\bnor\b/)) {
        const item = raw.replace(/^[\s*•-]+/, '').trim();
        const before = said;
        said = `${said}${item}, `.slice(-400);
        if (UNRELEASED_STATUS.test(item.replace(/[.!]+$/, ''))) continue;
        if (inOrder(item, NOT_YET, PUBLISH_WORD, UNTIL_WORD) || inOrder(item, PUBLISH_WORD, MUST_NOT_YET, UNTIL_WORD)) continue;
        const stated = item.replace(VI_ASKS, '$1');
        if (stated !== item && !PUBLISH_ORDER_NEGATOR.test(stated)) continue;
        if (PUBLISH_ORDER_NEGATOR.test(item)) negated = true;
        else if (/^(?:please\s+|now\s+|also\s+)*(?:run|execute|perform|chay)\s+\S/.test(item)) negated = false;
        const revoked = REVOCATION_ITEM.test(item);
        if (!revoked && !(negated && (/\b(?:release|publish|publication)\b/.test(item) || (bullet && prohibitionBlock ? VI_RELEASE.test(item) : bansViRelease(before, item)) || DIRECT_DEPLOY_BAN.test(item)))) continue;
        let verdict = revoked ? null : classifyProhibitionItem(item, authorized, proper);
        if (!verdict && !revoked && !/\b(?:release|publish|publication)\b/.test(item) && !VI_RELEASE.test(item)) verdict = { scope: 'deploy', conditional: false };
        if (prohibitions.length < 20) prohibitions.push({ span: item.slice(0, 160), line: line.trim().slice(0, 160), ...(verdict || { scope: 'workspace', conditional: false }) });
      }
    }
  }
  // A deploy-only ban does not prohibit an ordered npm publication; it stands only when no publication is ordered.
  const prohibited = prohibitions.some((entry) => entry.scope === 'workspace' && !entry.conditional)
    || (prohibitions.some((entry) => entry.scope === 'deploy') && !ordersPublicationFromText(text));
  return { text, prohibited, prohibitions };
}

export function ordersPublication(promptText = '') {
  return analyzeTaskIntent({ promptText }).semantic.publication === true;
}

function ordersPublicationText(promptText = '') {
  return ordersPublicationFromText(publicationScope(promptText).text);
}

// "release the lock", "publish the event to the queue": the object is something a program hands back or sends, not a
// package. It only counts as that when the object ends there ("release the memory leak fix" is still a release).
const RUNTIME_OBJECT = /^(?:(?:please|just|now|also)\s+)*(?:release|publish)\s+(?:(?:the|a|an|this|that|its|their|each|all|any|every)\s+)?(?:[\w-]+\s+){0,2}?(?:locks?|mutex(?:es)?|semaphores?|memory|handles?|connections?|reservations?|lease|buffers?|sockets?|cursor|permits?|ownership|references?|messages?|events?|topics?)(?=$|\s*[.:!?)]|\s+(?:when|after|before|once|in|on|to|back|from|if|so|as|at|by|during|now|immediately|first|correctly|properly)\b(?!(?<=\bto)\s+(?:the\s+)?(?:npm|(?:public\s+)?registry)\b))/;
// "publish is broken", "npm publish fails with E403": a report that publishing failed, not an order to publish.
const FAILURE_REPORT = /^(?:(?:please|just|now|also)\s+)*(?:npm\s+publish|publish|release)\s+(?:(?:len|to)\s+npm\s+)?(?:(?:is|are|was|were|keeps?)\s+(?:still\s+)?(?:broken|failing|failed|down|blocked|stuck|erroring|hanging|slow|wrong|crashing|timing|refused|rejected|off|disabled)|fails?|failed|failing|errors?\s+(?:out|with)|errored|broke|crashes|crashed|hangs|hung|times?\s+out|bi\s+(?:loi|fail\w*|hong|tu choi))(?=$|\s|[.:!?,])/;
// …unless the same line goes on to ask for another try: "publish failed, retry it", "release failed so release it today".
const TRY_AGAIN = /(?:[,.;]|\b(?:and|so|then|roi)\b)\s*(?:(?:please|just|now|then|so|and)\s+)*(?:(?:re-?try|re-?run)(?:\s+(?:it|that|now|please|the (?:publish|release)))*|try\s+(?:(?:it|that|to publish)\s+)?(?:again|once more)(?:\s+(?:now|please))*|(?:publish|release|ship)(?:\s+(?:it|this|now|today|again|please))*|(?:thu|chay|lam)\s+lai(?:\s+(?:di|nhe|nha|giup|minh|anh|luon))*)\s*(?=$|[,.;!]|\band\b)/;
// Two forms added to the orders, and nothing looser: in doubt there is no order.
// 1. A sentence that is only the Vietnamese order: "publish đi em", "ok publish lên npm nha".
const VI_ONLY_PUBLISH = /(?:^|[.!] )(?:(?:ok|oke|please|roi|gio|now|em) )*(?:npm )?(?:publish|release|phat hanh)(?: (?:len|npm|ban|moi|nay|giup|anh|em|v?\d+(?:\.\d+)+))* (?:di|luon|nhe|nha|ngay|npm|em|\d+(?:\.\d+)+)(?: (?:di|luon|nhe|nha|ngay|giup|anh|em))*(?=[!,]|\.(?!\d)|$)/;
// 2. The whole message is plain work then the publish. The work names no feature, control, script, step or document.
const PLAIN_WORK = '(?:commit|push|tag|merge|(?:chay|run) (?:the )?(?:tests?|lint|build|smoke tests)(?: lai)?|kiem tra lai|(?:sau khi )?test(?: lai)? (?:xong|xanh|pass(?: het)?)|(?:bump|tang) (?:the )?version|(?:sua|fix|build|merge) xong'
  + '|(?:sua|fix) (?:the )?(?:(?:loi )?(?:tests?|lint|build|typos?|ci|bugs?)|loi(?: (?:nay|chinh ta|login|upload|crash|\\d{3}))?))';
const WORK_THEN_PUBLISH = new RegExp(`^(?:(?:ok|oke|please|roi|gio|now|anh|em) )*${PLAIN_WORK}(?:(?: ?,| roi| va| xong| thi| sau do| and| then)+ ${PLAIN_WORK})*`
  + '(?: ?,| roi| xong| thi| sau do| and| then| va(?= (?:npm )?(?:publish|release) (?:npm|to npm|len npm|v?\\d)))+ (?:npm )?(?:publish|release|ship)(?: (?:it|npm|to npm|len npm|ban moi|ban|di|luon|nhe|nha|ngay|em|v?\\d+(?:\\.\\d+)+))*[.!]*$');
const addedOrder = (scopedText) => {
  const text = scopedText.trim().replace(/[ \t]+/g, ' ');
  return VI_ONLY_PUBLISH.test(text) || WORK_THEN_PUBLISH.test(text);
};

function ordersPublicationFromText(scopedText = '') {
  return remember('ordersPublicationFromText', scopedText, '', () => ordersPublicationFromTextPass(scopedText));
}
function ordersPublicationFromTextPass(scopedText = '') {
  let active = collapseInspectionSentences(scopedText).replace(/```[^]*?```|~~~[^]*?~~~/g, '')
    .replace(/^[ \t]*>.*$/gm, '').replace(/[“"][^”"\n]*[”"]|‘[^’\n]*’/g, '');
  for (const branch of defectRepairBranches(active)) active = active.replace(branch, '');
  let ordered = false;
  let blockNegated = false;
  for (const line of active.split('\n')) {
    const bullet = /^\s*(?:[-*\u2022]|\d+[.)])\s+/.test(line);
    if (!line.trim()) { blockNegated = false; continue; }
    if (!bullet) blockNegated = line.trim().length <= 80 && (PUBLISH_ORDER_NEGATOR.test(line) || PUBLISH_ORDER_HEADER.test(line)) && /:\s*$|^[^.]{0,40}$/.test(line.trim()) && !/\bnpm\s+publish\b/.test(line);
    // here and below a run of blanks or a long token is entered only at its start: from every position it took seconds
    for (const sentence of line.split(/(?:(?<!\s)\s+)?;\s*|\.\s+|\.$/)) {
      for (const hard of sentence.split(/\bthen\b|\bbut\b|\binstead\b/)) {
        let negated = bullet && blockNegated;
        for (const raw of hard.split(/,|\band\b|\bor\b|\bnor\b/)) {
          const item = raw.replace(/^[\s\-*\u2022]+|^\d+[.)]\s*/g, '').trim();
          if (UNRELEASED_STATUS.test(item)) continue;
          if (PUBLISH_ORDER_NEGATOR.test(item)) negated = true;
          else if (/^(?:please\s+|now\s+|also\s+)*(?:run|execute|perform|chay)\s+\S/.test(item)) negated = false;
          const commandItem = item.replace(/^(?:please|just|now|also|then)\s+/, '');
          const publication = /\bnpm\s+publish\b/.test(commandItem) && /^(?:npm\s+publish|run|do|execute|perform|thuc hien|go|ship|publish|release|push|tag|commit|verify|make|cut|chay)\b/.test(commandItem);
          const releaseOrder = !PAST_RELEASE_ITEM.test(item) && !RUNTIME_OBJECT.test(item) && /^(?:please\s+|just\s+|now\s+|also\s+)*(?:release|ship|publish)\s+(?!roi\s*[.!]*$|button\b|tab\b|flow\b|nothing\b|none\b|neither\b|instructions?\b|obligations?\b|policies\b|boundary\b|safety\b|history\b|line\b|receipts?\b|lich\s+su\b|progress\b|candidate\s+review\b|readiness\b|verifier\b|verification\b|evidence\b|policy\b|intent\b|notes\b|terminology\b)\S/.test(item);
          const politeItem = item.replace(/^(?:(?:please|just|now|also|then|vui long|hay)\s+)+/, '');
          const viPublish = /^(?:(?:su dung(?: lenh)?|phat hanh bang)\s+`?npm\s+publish\b|(?:dua|phat hanh|xuat ban|deploy|day)\b(?:[^.;\n]|\.(?=\d)){0,60}\b(?:len|to|vao)\s+npm\b)/.test(politeItem)
            || /^(?:(?:sua|fix|kiem thu|hoan tat)\b[^.;\n]*\b(?:va|roi|xong|sau do)\s+|(?:va|roi)\s+)(?:(?:phat hanh|xuat ban)(?:\s+(?:len|to|vao))?|(?:day|dua)\s+(?:len|vao))\s+npm\b/.test(politeItem)
            || /^(?:phat hanh|xuat ban)\s+npm(?:\s+(?:nhe|nha|di|luon|ngay))*\s*[.!]?$/.test(politeItem);
          if (!negated && !(FAILURE_REPORT.test(politeItem) && !TRY_AGAIN.test(line.slice(line.indexOf(raw)))) && (releaseOrder || viPublish || (publication && (
            (/^npm\s+publish\b/.test(politeItem) && (/^(?:[\s*•-]|\d+[.)])*(?:(?:please|just|now|also)\s+)*(?:npm\s+publish|run|execute|perform|commit|push|tag)\b/.test(hard.trim()) || /\bcontinue the release workflow:/.test(hard))) || PUBLISH_ORDER_IMPERATIVE.test(item)
            || /\b(?:chay|run)\s+`?npm\s+publish\b/.test(item)
            || /continue the release workflow:/.test(item))))) ordered = true;
        }
      }
    }
  }
  return ordered || addedOrder(scopedText);
}

const NOT_A_SERVICE = new Set(['only', 'if', 'unless', 'needed', 'necessary', 'unneeded', 'neu', 'khi', 'can', 'thiet', 'lai', 'len', 'vao', 'tren', 'di', 'nhe', 'nua', 'it', 'this', 'that', 'them', 'the', 'all', 'everything', 'service', 'services', 'again', 'now', 'to', 'and', 'then', 'artifact', 'artifacts', 'image', 'images', 'build', 'qua', 'via', 'through', 'bang', 'tu', 'from', 'voi', 'with', 'toi', 'da', 'nhung', 'moi', 'khac',
  // Vietnamese function words typed without diacritics ("restart rieng X", "trien khai phu hop", "kiem chung").
  'phu', 'hop', 'rieng', 'kiem', 'chung', 'tra', 'chinh', 'cac', 'mot', 'cua', 'cho', 'de', 'va', 'roi', 'sau', 'duoc', 'theo', 'ngay', 'luon', 'xong', 'het', 'ca', 'thu', 'that', 'dung', 'cung', 'nay', 'do', 'lan', 'tiep', 'thanh', 'cong', 'ban', 'bao', 'gom']);
// A required service target must be a name the owner actually typed: a word whose diacritics were stripped
// ("phù" -> "phu", "riêng" -> "rieng") is prose, not a service no native command could ever name.
function typedToken(name, rawPrompt) {
  if (typeof rawPrompt !== 'string' || !rawPrompt) return true;
  return rawPrompt.toLowerCase().split(/[^\p{L}\p{N}_.-]+/u).some((token) => token === name || token.replace(/[.,:;]+$/, '') === name);
}
function nativeOperationGoal(domain, actionable, text, rawPrompt = '') {
  const goal = { domain, target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [] };
  const clauses = actionable.join(' . ');
  if (domain === 'git-integrity') {
    const verbs = [...clauses.matchAll(/\bgit\s+(push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b/g)].map((m) => m[1]);
    // "commit rồi đẩy lên origin" orders a push. Only right after the commit and at the end: "… sau", "nếu đã …" do not.
    if (/\bcommit(?:\s*,)?(?:\s+(?:roi|va))?(?:\s+\.)?\s+day len (?:origin|remote|github)(?: (?:nhe|nha|di))?[.!\s]*$/.test(clauses)) verbs.push('push');
    for (const clause of actionable) {
      const bare = clause.match(GIT_ORDER_LEAD);
      if (bare) verbs.push(bare[1]);
    }
    goal.requiredTargets = [...new Set(verbs)];
    goal.check = /\bfsck\b/.test(text) ? 'fsck' : /\bdiff\s+--check\b/.test(text) ? 'diff-check' : null;
    if (actionable.some((clause) => PRIVATE_ORDER.test(String(clause).replace(/"[^"\n]*"|`[^`\n]*`/g, ' ')))) goal.visibility = 'PRIVATE';
    return goal;
  }
  const services = [...clauses.matchAll(/\b(?:restart|redeploy|deploy|khoi dong lai|trien khai)\s+(?:the\s+|lai\s+)?([a-z0-9][\w.-]*)/g)]
    .map((m) => m[1]).filter((name) => !NOT_A_SERVICE.has(name) && !/^\d+(?:\.\d+)+/.test(name) && !/^[a-z0-9_-]+\.[a-z]{1,5}$/.test(name)
      && name.length >= 2 && typedToken(name, rawPrompt));
  goal.requiredTargets = [...new Set(services)];
  const deployScript = clauses.match(/\b(?:via|qua|through|bang)\s+(?:the\s+)?(?:\.\/|[\w./-]*\/)?([\w-]+\.sh)\b/)?.[1] || clauses.match(/(?:^|\s)(?:\.\/|[\w./-]*\/)?([\w-]+\.sh)\s+--deploy/)?.[1] || null;
  // The owner-named deploy script is the single native mutation; project/service words around it are its
  // subject, not separate commands, so they must not become targets no script invocation can ever name.
  if (deployScript) {
    goal.deployCommand = deployScript.slice(0, 64);
    // Drop only the script's own subject: the name right after deploy/trien khai that sits before "via <script>".
    const subject = clauses.match(/\b(?:redeploy|deploy|trien khai)\s+(?:the\s+)?([a-z0-9][\w.-]*)(?:\s+(?:production|prod|staging|artifact|image))*\s+(?:via|qua|through|bang)\s+(?:the\s+)?(?:\.\/|[\w./-]*\/)?[\w-]+\.sh\b/)?.[1];
    goal.requiredTargets = goal.requiredTargets.filter((name) => name !== subject && !/^(?:production|prod|staging)$/.test(name));
  }
  const FS_PATH = /^\/(?:tmp|private|var|users|volumes|home|opt|etc)\b|\.[a-z0-9]{1,5}$/;
  const urlPath = text.match(/\bhttps?:\/\/[^\s/]+(\/[a-z0-9_.\/-]*)/)?.[1];
  const ctxPath = text.match(/\b(?:curl|get|endpoint|health|url)\b[^\n/]{0,20}\s(\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*)/)?.[1];
  // A bare absolute path names the probe only next to a probe word ("verify /v1/models returns 200"); a path in a
  // filesystem context (backup dir, "nam o", folder) never does. Trailing sentence punctuation is not part of it.
  const PROBE_WORD = /\b(?:curl|get|endpoint|health|url|returns?|http|status)\b/;
  const FS_CONTEXT = /\b(?:backups?|nam o|located|thu muc|directory|folder|duoi|under)\b/;
  const barePaths = [...text.matchAll(/(?:^|\s)(\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*)/g)].filter((m) => {
    const near = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
    return PROBE_WORD.test(near) && !FS_CONTEXT.test(near);
  }).map((m) => m[1]);
  const probePath = [urlPath, ctxPath, ...barePaths].map((candidate) => candidate?.replace(/[.,;:]+$/, ''))
    .find((candidate) => candidate && !FS_PATH.test(candidate) && !FS_CONTEXT.test(candidate)) || null;
  const probeStatus = text.match(/\b(?:returns?|returning|responds?(?:\s+with)?|http|status(?:\s+code)?)\s+([1-5]\d\d)\b/)?.[1] || null;
  if (probePath || probeStatus) goal.probe = { path: probePath, status: probeStatus };
  return goal;
}

const NON_ORDER_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|repair|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|restart|sua|viet|chinh|them|tao|xoa';
const VERIFICATION_GOAL = /(?:^|\n)[ \t*#_-]*(?:muc tieu|goal|purpose|objective)\s*:[^\n]*\b(?:xac nhan|verify|confirm|kiem tra|validate|double-?check|re-?run)\b/;
const CONDITIONAL_BRANCH = /(?:^|\n|\.\s+)[ \t]*(?:\d+[.)]\s*)?(?:neu\s+(?:phat hien\s+(?:false-block|loi|bug|defect)|co\s+(?:source fix|sua doi))|if\s+(?:(?:a\s+)?(?:bug|defect|failure)\s+is\s+found|(?:you\s+)?find\s+(?:a\s+)?(?:bug|defect)))\b[^\n]*?(?=\.\s+|$|\n)/g;
const GOAL_LABEL = /\b(?:muc tieu|goal|purpose|objective)\s*:/g;
const DISPOSABLE_SETUP = /\b(?:tao|create)\s+(?:mot\s+)?(?:project|du an)\s+(?:thu nghiem|test|disposable|doc lap)\b(?:\s+(?:doc lap|independent))?/g;
const noVerbList = () => new RegExp(`\\bno\\s+(?:${ORDER_VERBS})\\b(?:\\s*,\\s*(?:${ORDER_VERBS})\\b)*`, 'g');
// A comma ends a ban only when an order of its own follows: "do not touch the old files, fix the login bug". A list of
// bans ("do not edit code, add files, or commit") reads the same up to the comma, so the ban wins unless the ban names
// only a part, is not about changing anything, or the order opens with "just"/"chỉ". Publishing never opens an order here.
const BAN_OPENS = /\b(?:do\s+not|don['’]?t|must\s+not|never|shall\s+not|khong|chua)\s+/;
const OWN_ORDER = /^(?:(?:please|now|then|vui long|xin|ma)\s+)*((?:(?:chi|just|only|instead|hay)\s+(?:can\s+)?)?)(fix|repair|implement|add|create|write|update|refactor|edit|modify|change|remove|delete|rename|replace|build|optimi[sz]e|improve|bump|upgrade|downgrade|migrate|revert|uninstall|sua|viet|them|tao|xoa|doi|cap nhat|toi uu|bo sung|chinh|cai|lam)\s+(\S.*)$/;
const CHANGE_OR_SHIP = /\b(?:fix|repair|implement|add|create|write|update|refactor|edit|modify|change|remove|delete|rename|replace|build|touch|install|sua|viet|them|tao|xoa|doi|cap nhat|bo sung|chinh|cai|(?<!su )dung(?!\s+lai)|cham|commit|push|publish|release|deploy|merge|tag|restart)\b/;
const ITEM_LEAD = /^(?:run|execute|chay|stop|dung|commit|push|publish|release|deploy|redeploy|merge|tag|restart|install|touch|fix|repair|implement|add|create|write|update|refactor|edit|modify|change|remove|delete|rename|replace|build|sua|viet|them|tao|xoa|doi|cap nhat|bo sung|chinh|cai|lam|trien khai|phat hanh)\b/;
const NAMES_A_PART = /\b(?:old|else|other|others|existing|generated|unrelated|that|those|these|this|rest|remaining|cu|khac|do|nay|con lai|rac|san co|hien tai|hien co|khong lien quan)\b|[\w-]\.[a-z]\w*\b|\w\/\w/;
const ONLY_GENERIC = /^(?:(?:any|the|new|more|all|bat ky|source|code|files?|commands?|tests?|docs?|branch(?:es)?|config|dependenc(?:y|ies)|packages?|ma nguon|lenh|thu vien|tai lieu|gi|nao|ca|them|moi)\s*)*$/;
const NAMES_ONE_THING = /\b(?:the|an?|this|that|my|our|its|loi|bug|moi|nay|do|giup|nhanh|toc do|hieu nang)\b|[\w-]\.[a-z]\w*\b|\w\/\w/;
const unclosed = (text) => text.lastIndexOf('(') > text.lastIndexOf(')');
const WRITES_THE_ANSWER = /^(?:(?:a|an|the|me|up|short|brief|quick|your|my|cho (?:toi|minh|anh|em)|ra|mot|ban)\s+)*(?:summary|report|list|answer|reply|explanation|review|analysis|plan|proposal|findings|recommendations?|comparison|bao cao|tom tat|danh sach|cau tra loi|giai thich|phan tich|ke hoach|de xuat|nhan xet)\b|^(?:me|us|down)\b|\bin (?:your|the) (?:reply|answer|response|message)\b|\btrong (?:cau )?tra loi\b/;
// Any other verb the shared change-order predicate knows (move, split, convert, extract into, enable, ...) is an order too:
// the item is shaped like an OWN_ORDER match so the same checks apply. Derived, not a second verb list.
const OWN_ORDER_SHAPE = /^(?:(?:please|now|then|vui long|xin|ma)\s+)*((?:(?:chi|just|only|instead|hay)\s+(?:can\s+)?)?)(\S+)\s+(\S.*)$/;
function sharedOwnOrder(item) {
  const shaped = OWN_ORDER_SHAPE.exec(item);
  if (!shaped) return null;
  const bare = item.slice(item.indexOf(shaped[2], shaped[1].length));
  return isChangeOrderClause(bare) ? shaped : null;
}
/** `onlyExplicit`: the prompt already bans every write, so only "just …" / "chỉ …" opens an order. */
function endBansAtOwnOrders(source, onlyExplicit = false) {
  return source.replace(/[^.;\n]+(?:\.(?=\w)[^.;\n]+)*/g, (sentence) => {
    const ban = BAN_OPENS.exec(sentence);
    if (!ban || !sentence.includes(',', ban.index)) return sentence;
    const parts = sentence.slice(ban.index).split(',');
    if (parts.length > 50) return sentence;
    const banned = parts[0].slice(ban[0].length);
    const notNeeded = /^(?:can|phai|need(?:ed)?)\b/.test(banned);
    const changes = !notNeeded && CHANGE_OR_SHIP.test(banned);
    const part = NAMES_A_PART.test(banned);
    // A denied permission lists what is denied, and a comma at the end of the line says the list goes on.
    const denies = /\b(?:cap phep|cho phep|duoc phep|allow\w*|authori[sz]e\w*|permit\w*)\b/.test(banned) || !parts.at(-1).trim();
    let listed = false;
    for (let i = 1; i < parts.length; i += 1) {
      const item = parts[i].trim();
      const order = OWN_ORDER.exec(item) ?? sharedOwnOrder(item);
      const own = order && !/\b(?:gi ca|bat ky|any|anything)\b/.test(order[3]) && !WRITES_THE_ANSWER.test(order[3]) && (() => {
        if (/^(?:chi|just|only|instead)\b/.test(order[1])) return true;
        if (listed || denies || unclosed(parts.slice(0, i).join(','))) return false; // (examples, in parentheses)
        const rest = parts.slice(i).join(',');
        const list = parts.slice(i + 1).map((next) => next.trim()).filter((next) => ITEM_LEAD.test(next));
        if (/\b(?:or|nor|hoac)\b|\S\s+hay\s/.test(rest) || (ONLY_GENERIC.test(order[3]) && !notNeeded)) return false;
        if (parts.slice(i + 1).some((next) => /^\s*(?:(?:and|then|also|roi|va|git|npm|gh|force|auto)[\s-]+)*(?:commit|push|publish|release|deploy|merge|tag|day len|phat hanh|trien khai)\b(?!.*\b(?:luon|giup)\b)/.test(next))) return false;
        if (onlyExplicit || /^(?:delete|remove|xoa)$/.test(order[2]) || (order[2] !== 'fix' && /^(?:it|them|no|chung)\b/.test(order[3]))) return false;
        if (!changes) return true;
        if (part && !list.length) return true;
        return (part || !list.length) && NAMES_ONE_THING.test(order[3]);
      })();
      if (own) return `${sentence.slice(0, ban.index)}${parts.slice(0, i).join(',')}; ${[`${order[2]} ${order[3]}`, ...parts.slice(i + 1)].join(',')}`;
      if (ITEM_LEAD.test(item)) listed = true;
    }
    return sentence;
  });
}
export function neutralizeNonOrders(text, onlyExplicit = false) {
  return remember('neutralizeNonOrders', text, onlyExplicit || '', () => neutralizeNonOrdersPass(text, onlyExplicit));
}
function neutralizeNonOrdersPass(text, onlyExplicit = false) {
  let source = publicationScope(text).text.replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  source = endBansAtOwnOrders(source, onlyExplicit);
  if (VERIFICATION_GOAL.test(source)) source = source.replace(GOAL_LABEL, ' ').replace(CONDITIONAL_BRANCH, '\n').replace(DISPOSABLE_SETUP, ' ');
  // A labeled goal/acceptance span enumerates desired end states, so it is an order only when one of its own
  // sentence fragments is imperative ("goal: ship it, then update the docs" orders; "goal: clean install and
  // normal ukit update pass" does not — "update" there is a noun inside the acceptance criterion).
  source = source.replace(/(^|\n|[.;]\s[ \t]*)([ \t*#_-]*(?:(?:final\s+)?(?:product\s+)?(?:muc tieu|goal|purpose|objective|acceptance criteria|tieu chi)\s*:))([^\n]*)/g,
    (m, pre, label, content) => {
      const frags = content.split(/\s*(?:[;,.]|\band\b|\bor\b|\bthen\b|\bva\b)\s*/).filter(Boolean);
      return frags.some((f) => IMPERATIVE_ORDER.test(f) || MODAL_ORDER.test(f)) ? m : pre + label;
    });
  source = source
    .replace(/\bno\s+git\s+(?:push|tag)\b(?:\s*\/\s*tag\b)?/g, ' ')
    .replace(/\brelease\s+verifier\b/g, 'verification topic')
    .replace(/\b(?:but|however)\s+(?=(?:run|execute|implement|modify|edit)\b)/g, '; ')
    .replace(/\b(?:add|create|write)\s+(?:bounded\s+)?(?:independent\s+)?(?:adversarial\s+)?(?:replay\s+)?(?:variants|cases|tests|fixtures|evidence)\s+in\s+scratch\s+only\b/g, 'review replay');
  const publicationList = '(?:ci|commit|push|tag|release|(?:npm\\s+)?publish)';
  source = source.replace(new RegExp(`\\b(?:no|forbidden|prohibited|banned)\\s*:?\\s+${publicationList}\\b(?:\\s*(?:,|and|or)\\s*${publicationList}\\b)*`, 'g'), ' ');
  return source.replace(noVerbList(), ' ')
    .replace(/\brelease-(?:publication|verification)\b|\brelease\s+(?:instructions?|authorization|obligations?|policies|readiness)\b/g, 'publication topic')
    .replace(/\brelease\s+(?:safety|verification\s+plan)\b/g, 'publication topic')
    .replace(new RegExp(`(^|[\\n.;]\\s*)(?:(?:please|just|now|also)\\s+)*${PAST_RELEASE_SOURCE}[^.;\\n]*`, 'g'), '$1publication topic')
    .replace(/^[ \t]*[-*+•][ \t]*owner\s+yeu\s+cau\b[^\n]*/gm, ' ')
    .replace(/^([ \t]*[-*+•][ \t]*)release\s+progress\s+reporter(?=[ \t]*(?:,|$))/gm, '$1progress reporter')
    .replace(/^[ \t]*(?:[-*+\u2022]|\d+[.)])[ \t]*(?:negative|positive)\s+controls?\b[^\n]*(?:\n(?![ \t]*(?:[-*+\u2022]|\d+[.)])|[ \t]*\n)[^\n]*)*/gm, ' ')
    .replace(/(?:^|(?<=[.;][ \t]))[^.;\n]*\b(?:khong\s+(?:cho\s+phep|duoc|lam)|(?:does|do|did|is|are)\s+not\s+(?:allow|permit|authori[sz]e)\w*|not\s+(?:allowed|permitted|authori[sz]ed)|prohibitions?|prohibited(?:\s+actions?)?|forbidden(?:\s+actions?)?|banned|must\s+not\s+do)\s*:[ \t]*(?:\n[ \t]*(?:[-*+\u2022]|\d+[.)])[^\n]*)+/gm, ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|shall\\s+not)\\s+[^.;\\n]*?(?=\\s+(?:and|va)\\s+(?:${NON_ORDER_VERBS})\\b|\\s+(?:but|nhung|then|however)\\b|[.;\\n]|$)`, 'g'), ' ')
    // Negated sufficiency ("git commit/tag/release chua du de ban giao", "a git commit is not enough /
    // insufficient"): the negation sits AFTER the operation enumeration, so the khong/chua span strip
    // below would remove only the predicate tail and leave the bare "git commit/tag/release" fragment
    // standing as a phantom imperative. Consume the enumeration together with its negated predicate.
    .replace(new RegExp(`\\b(?:(?:git|npm)\\s+)?(?:commit|push|tag|release|deploy(?:ment)?|redeploy|restart|publish|phat\\s+hanh|trien\\s+khai)(?:\\s*/\\s*(?:commit|push|tag|release|deploy(?:ment)?|redeploy|restart|publish|phat\\s+hanh|trien\\s+khai))*\\s+(?:(?:(?:is|are|was|were)\\s+)?(?:not\\s+(?:enough|sufficient)|insufficient)\\b|(?:(?:tuyet\\s+doi\\s+)?khong|chua)\\b)[^.;\\n]*`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:(?:tuyet\\s+doi\\s+)?khong|chua)\\s+[^.;\\n]*?(?=\\s+(?:nhung|tuy nhien)\\b|[.;\\n]|$)`, 'g'), ' ')
    .replace(/"[^"\n]*\s[^"\n]*"|`[^`\n]*\s[^`\n]*`|\u201c[^\u201d\n]*\u201d/g, ' ')
    .replace(/\b(?:uu tien|prefer(?:red)?)\s+(?:a\s+|an\s+)?(?:configuration|config|cau hinh)\s+(?:change|changes|update|thay doi)\b/g, ' ')
    .replace(/\b(?:neu\s+(?:chi\s+)?(?:phai|can|thieu|khong du|bang chung chua du)(?![^.;\n]*\b(?:restart|deploy|xoa|delete|remove|cancel)\b)|if\s+(?:needed|necessary|required|evidence is insufficient))\b[^.;\n]*/g, ' ')
    .replace(/[^.;\n]+/g, (part) => { // a question, up to its last '?'; one pass, because one regex for it took 18 s on a 20k line
      const q = part.lastIndexOf('?');
      return q >= 0 && /\b(?:nao|gi|sao|bao nhieu)\b/.test(part.slice(0, q)) ? ` ${part.slice(q + 1)}` : part;
    })
    .replace(/\b(?:truoc khi|before)\s+(?:quay lai|tro lai|returning|going back|you (?:go|return)|we (?:go|return))\b[^.;\n]*/g, ' ')
    .replace(/\b(?:cua|do|tu)\s+chinh\b|\bchinh\s+(?:cac|nhung|phien|no|minh|toi|ban than)\b/g, ' ')
    .replace(/\bchinh\s+(?:xac|sach)\b|\b(?:phuong an|cach|de xuat|ban)\s+(?:sua|fix)\b|\b(?:diem|cho|muc|phan)\s+(?:phai|can|nen)\s+(?:sua|fix)\b/g, ' ')
    .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
    .replace(/\bwrite\s+permission\b/g, 'permission')
    .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
    .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
    .replace(/(?:^|[\n.;])[ \t]*(?:(?:[-*+•]|\d+[.)])[ \t]*)?(?:outputs?|reports?|deliverables?|each|lists?|includes?|fields?|format|sections?|columns?)(?:\s+\w+){0,3}?\s*:(?:[^\n.;]|\.(?=\w))*/g,
      (span, offset, whole) => {
        const fixNouns = /\bfix(?:es)?(?:\s+applied\b|\s+(?:directions?|lists?|plans?|suggestions?|proposals?|items?|entries?|notes?|findings?|acceptance|recommendations?)\b)(?=\s*(?:,|$))|\bfixes\b(?=\s*(?:,|$))/g;
        const residual = span.replace(fixNouns, ' ');
        if (residual === span) return span;
        if (new RegExp(`\\b(?:then|${NON_ORDER_VERBS}|${ORDER_VERBS})\\b`).test(residual)) return span;
        const tail = whole.slice(offset + span.length);
        if (tail.split(/(?:(?<!\s)\s+)?(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/).some((clause) => CLAUSE_ORDER_LEAD.test(clause))) return span;
        return residual;
      });
}

const READ_ONLY_DECLARATION = /\breviewer\s*[,—:-]?\s+read[\s_-]*only\b|\bread[\s_-]*only(?:\s+\w+){0,3}?\s+(?:audit|investigation|review|analysis|inspection|inventory|task|request|session|pass|check|diagnos\w+|verification|forensics?|reports?)\b|(?:^|\n)(?:[^\S\n]|[*#>_-])*read[\s_-]*only\s*[.:!—-]|\b(?:audit|investigation|review|analysis|inventory)[\s-]*only\b|[(,]\s*read[\s_-]*only\s*[).]|\bchi\s+(?:doc|audit|kiem tra|kiem ke|phan tich|dieu tra)\b|\bkhong\s+sua\b(?=\s*(?:$|[.,;:!?)\n])|\s+(?:code|file|files|source|repo|repository|gi|bat|moi|them|lai|nua|du\s+an|tai\s+lieu|test|tests|mot|nao|ca|ledger|gate|receipts?|worklog)\b)|\b(?:make|with)\s+no\s+(?:source\s+|code\s+|file\s+)?(?:changes|edits|modifications)\b|\b(?:do\s+not|don't|dont|never)\s+(?:\w+\s+){0,2}edits?\b/;
const ORDER_VERBS = 'implement|fix|repair|apply|refactor|modify|edit|write|update|add|create|build|install|deploy|redeploy|restart|push|commit|rename|remove|delete|replace|change|sua|viet|chinh|them|bo sung|tao|xoa|enable|disable|set|toggle|configure|migrate|upgrade|publish|release|trien khai|khoi dong lai|(?:run|execute)\\s+(?:git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)|(?:npm|yarn)\\s+publish)|git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)';
const IMPERATIVE_ORDER = new RegExp(`^(?:[-*+\\u2022>\\d.)\\s]*)(?:(?:please|hay|vui long|now|also|first|then)\\s+)*(?:${ORDER_VERBS})\\b\\s+\\S`);
const MODAL_ORDER = new RegExp(`\\b(?:please|hay|vui long|need to|needs to|must|should|want(?:\\s+you)? to|toi muon|can phai|yeu cau)\\s+(?:[\\w-]+\\s+){0,2}(?:${ORDER_VERBS})\\b`);
function hasExplicitOrder(clauses) {
  return clauses.some((clause) => IMPERATIVE_ORDER.test(clause) || MODAL_ORDER.test(clause));
}
const CLAUSE_ORDER_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:commit|push(?!\s+back\b)|publish|release(?!\s+(?:notes?|process|works?|plan|candidate|checklist)\b)|apply|(?:run|execute)\s+(?:the\s+)?(?:implementation|build|migration|deploy(?:ment)?|publish|release|script|command))\b/;
// "the repair orders", "repair status" name a thing; "set out your findings" and "switch branches: explain how" ask for words.
const SET_ORDER_LEAD = /^(?![^:.;\n]{0,60}:\s*(?:please\s+)?(?:explain|describe|how|why|what|tell me|giai thich|mo ta)\b)(?:[-*+\u2022>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then|(?:can|could|would) you)\s+)*(?:set(?!\s+(?:out|forth)\b)|turn(?=\s[^.;\n]*\b(?:on|off|into)\b)|switch|toggle|enable|disable|bump|swap|hide|extract(?=\s[^.;\n]*\b(?:into|out|to|as)\b)|repair(?!\s+(?:shops?|orders?|jobs?|tickets?|status|costs?|history|requests?|kits?|services?|manuals?|guides?|reports?|logs?)\b))\s+(?!(?:is|are|was|were|of|up for)\b)\S/;
const ADDITIVE_ORDER_LEAD = /^(?:[-*+\u2022>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:add|create|build|implement|them|bo sung|tao)\s+(?=[^.;\n]{0,80}?(?:\b(?:tests?|checks?|e2e|specs?|fixtures?|files?|modules?|functions?|features?|endpoints?|handlers?|resolvers?|parsers?|helpers?|scripts?|hooks?|options?|flags?|source|code)\b|\.[cm]?[jt]sx?\b))/;
function ordersChangeAcrossClauses(clauses) {
  return clauses.some((clause) => CLAUSE_ORDER_LEAD.test(clause));
}
const GIT_ORDER_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|chi|now|also|first|then|roi|sau do)\s+)*(commit|push(?!\s+back\b))\b/;
const PRIVATE_ORDER = /\b(?:make|set|keep|switch|change|lam|giu|chuyen|dat)\b[^.;\n]{0,40}\b(?:private|rieng tu|che do private)\b|\bvisibility\s+(?:to\s+|sang\s+)?private\b|\b(?:create|tao|push|publish|day)\b[^.;\n]{0,40}\b(?:private\s+(?:github\s+|git\s+)?(?:repo|repos|repository|remote)|(?:repo|repos|repository|remote)\s+(?:github\s+)?private)\b|\b(?:to|vao|len|tren)\s+(?:the\s+)?private\s+(?:repo|repository|remote)\b/;
// "Answer only and change nothing: which file ...?" is a question by the owner's own words. The phrase must stand on
// its own ("answer only after you fix it" does not), and any order left in the rest of the prompt wins.
const ANSWER_ONLY = /\b(?:answer|reply)\s+only\b(?=\s*(?:[.,:;!?\n—-]|and\s+(?:change|edit|modify)\s+nothing\b|$))|\b(?:only|just)\s+answer\b(?=\s*(?:[.,:;!?\n—-]|(?:the|this|my)\s+question\b|$))|\bchi\s+(?:can\s+)?tra\s+loi\b(?=\s*(?:[.,:;!?\n—-]|cau\s+hoi\b|$))/;
const CHANGE_NOTHING = /\b(?:change|edit|modify)\s+nothing\b(?=\s*(?:[.,:;!?\n—-]|$))/g;
// "Change no file." bans every write, so whatever else the prompt asks for is reading, unless it also orders a change.
const NO_WRITE_AT_ALL = /\b(?:(?:do not|don't|dont|never)\s+(?:change|edit|modify|touch|delete|remove|rename)\s+(?:any\s+(?:files?|code)|anything)|(?:change|edit|modify|touch)\s+(?:nothing|no\s+(?:files?|code))|khong\s+(?:thay doi|sua|chinh sua)\s+(?:file|code|gi)(?:\s+(?:nao|gi|ca|het))?)\b(?=\s*(?:[.,:;!?\n—-][^\S\n]*(?!(?:except|unless|until|other than|before|but|tru|cho den)\b)|$))/;
function asksForAnswerOnly(prompt) {
  const plain = endBansAtOwnOrders(prompt, true);
  if (!ANSWER_ONLY.test(plain) && !NO_WRITE_AT_ALL.test(plain)) return false;
  const rest = plain.replace(CHANGE_NOTHING, ' ').replace(new RegExp(NO_WRITE_AT_ALL.source, 'g'), ' ; ').replace(new RegExp(ANSWER_ONLY.source, 'g'), ' ; ');
  const clauses = neutralizeNonOrders(rest, true).split(/\s*(?:[;:\n,!?—]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b|\bbut\b|\bnhung\b(?!\s+gi\b))\s*/);
  return !hasExplicitOrder(clauses) && !ordersChangeAcrossClauses(clauses)
    && !clauses.some((clause) => CHANGE_LEAD.test(clause) || ADDITIVE_ORDER_LEAD.test(clause) || GIT_ORDER_LEAD.test(clause) || isChangeOrderClause(clause));
}
// "Run the suite and tell me whether X is covered", "research A, compare two ways and recommend one": the owner asks for what
// was found. Every clause must run a check, study, or report; the only other clause allowed is a noun or question phrase
// that continues one ("and non-numeric fields"). Any clause not known to be harmless ("sort it out") keeps the order.
const POLITE = String.raw`^(?:[-*+•>\d.)\s]*)(?:(?:please|just|hay|vui long|now|also|first|then|(?:can|could|would|will) you|giup (?:toi|minh|anh|em)|cho (?:toi|minh|anh|em)(?!\s+biet))\s+)*`;
const CHECK_COMMAND = String.raw`(?:node\s+--test|(?:npm|yarn|pnpm)\s+(?:run\s+)?(?:test|lint)|npx\s+(?:vitest|jest|eslint|tsc)|vitest|jest|pytest|(?:cargo|go)\s+(?:test|clippy|vet))\b`;
const RUN_CHECK = new RegExp(String.raw`${POLITE}(?:(?:(?:re-?)?run|execute|chay(?:\s+(?:lai|thu))?)\s+(?:[^;]{0,60}?\b(?:tests?|suite|lint(?:er)?|typecheck|kiem thu)\b|${CHECK_COMMAND}|(?:(?:the|all|both)\s+)*(?:unit|integration|e2e|smoke)$)|${CHECK_COMMAND})`);
const STUDY = new RegExp(String.raw`${POLITE}(?:compare|research|study|look into|so sanh|nghien cuu|tim hieu)\b`);
const TELL = new RegExp(String.raw`${POLITE}(?:tell me|let me know|show me|report|recommend|explain|summari[sz]e|list|cho (?:(?:toi|minh|anh|em)\s+)?biet|bao (?:lai|cao)|noi (?:lai|cho|ro)|de xuat|khuyen nghi|giai thich|liet ke|tom tat)\b`);
const NAMES_A_CHANGE = /\bafter\b|\bsau khi\b|--fix\b|--write\b|--update\b|\s-u\b|\b(?:fix|repair|implement|add|update|edit|write|create|remove|delete|rename|replace|change|refactor|rewrite|make|build|install|deploy|commit|push|publish|release|ship|merge|migrate|clean|patch|correct|resolve|handle|address|format|upgrade|downgrade|revert|restore|apply|set|turn|enable|disable|improve|optimi[sz]e|convert|move|bump|generate|save|use|do|sua|them|bo sung|xoa|doi|tao|viet|lam|cap nhat|don|ghi|luu|cai|go|chinh|dung|ap dung|trien khai|xu ly|khac phuc|giai quyet|nang|ha|day|phat hanh)\b/;
// Words that hang further work on a report ("tell me once it is patched", "báo lại xong xử lý luôn"), and a report written to a file.
const MORE_WORK = /\b(?:(?:you|ban|em)(?:(?:'|’| i| )?ve)?(?: (?:have|had|just|now|finally|since|already|then|also|actually|vua|moi|da vua|da moi))* (?:changed|fixed|modified|edited|did|done|made|(?:had to|needed to|were able to|managed to|ended up) (?:chang|fix|modify|edit|do|mak|resolv|repair|correct|patch|updat|add|remov|replac|rewrit|clean|delet|disabl|get (?:\w+ ){0,3}(?:green|passing|to pass|working))\w*|resolved|repaired|corrected|patched|updated|added|removed|replaced|rewrote|cleaned|deleted|disabled|turned off|(?<!\bhow many (?:\w+ ){0,2}(?:you|ban|em) )got (?:\w+ ){0,3}(?:green|passing|to pass|working)|da (?:sua|lam|xoa|them|doi|tat|bo|viet)|sua)|got (?:resolved|fixed|repaired|patched|corrected|changed)|(?<=\b(?:bao (?:lai|cao)|noi (?:lai|ro)|liet ke|biet)(?: cho (?:toi|minh|anh|em))? )da (?:sua|fix|lam|xoa|them|doi|tat|bo|viet) (?:(?:duoc )?(?:nhung |cac |cai )?gi)|(?:nhung|cac) (?:gi|loi|bug|test|file|cho|phan)(?: (?:da|vua|moi|duoc))+ (?:sua|fix|lam|xoa|them|doi|tat|bo|viet)(?=\s*(?:$|[.;,!?\n]|\b(?:nhe|nha)\b))|(?:thi|cung) (?:phai )?(?:sua|fix)|(?<!\bda )sua (?:lai|giup|di)|after\w*|once|until|before|while|unless|as well|by \w+ing|sau (?:khi|do)|truoc khi|cho den|trong khi|dong thoi|xong|luon|xu ly|khac phuc|kem (?:theo )?(?:sua|fix|va|cap nhat|them|xoa|viet))\b|\b(?:in|into|to|as|vao|trong|ra|thanh)\s+(?:(?:a|an|the|mot|new)\s+)*(?:\S*\.(?:md|txt|json|html|csv|pdf|docx?)\b|(?:\w+\s+)?(?:file|doc|docs|document|changelog|readme|wiki|issue|ticket|slack)\b)/;
const CONTINUES = /^(?:(?:non-[a-z]+|the|its|their|other)(?:\s+[a-z-]+){0,3}|(?:what|which|whether|how|why|where|vi sao|tai sao|cai nao|cach nao)\b(?:\s+[\w./-]+){0,8}|(?:many )?(?:thanks|thank you|thx|cam on)(?: (?:you|a lot|so much|in advance|ban|nhe|nhieu))?|please|nhe|nha|ok(?:ay)?|(?:co )?duoc(?: (?:khong|chua|chu))?|(?:make )?no (?:changes?|edits?|fix(?:es)?)(?: (?:please|needed|yet))?|nothing else|that(?: i|')s (?:all|it)|(?:just|only) that|(?:(?:unit|integration|e2e|smoke|full|whole|bo|toan bo) )?(?:tests?|suite|lint(?:er)?|typecheck|coverage|e2e|eslint|vitest|jest|tsc)(?: only)?|(?:unit|integration|e2e|smoke)(?: only)?|(?:pass(?:ed|es)?|fail(?:ed|ures?|s)?|skip(?:ped|s)?)(?: (?:counts?|tests?|numbers?))?|(?:(?:node|python|ruby|java|go|php|version) )?v?\d[\d.x]*)$/;
// "Compare React and Vue": the word after a study clause is the second thing studied, unless it is an order of its own. More than
// one word only when written as a name ("Redux Toolkit"), since "and wire caching" looks the same otherwise.
const SECOND_NAME = /^(?!(?:proceed|continue|start|begin|go|tidy|finish|run|test|verify|check|ok|tiep tuc|bat dau)$)[@\w][\w./@+#-]*$/;
// "…before I merge": what the owner will do next, not part of the ask.
const OWNERS_NEXT_STEP = /\b(?:before|truoc khi)\s+(?:i|we|toi|minh|anh|chung toi)\s+[a-z]+(?:\s+(?:it|this|that|(?:the|my|our)\s+\w+))?(?:\s+(?:nhe|nha|please))?(?=\s*(?:[.,;:!?\n]|$|\b(?:and|then|va|roi)\b))/g;
// "có lỗi gì không rồi báo lại": a "không" that ends its clause asks, it forbids nothing.
const ASKING_KHONG = /\s+khong(?=\s*(?:[.,;:!?\n]|$|\b(?:roi|va|thi|nhe|nha)\b))/g;
/** `written` is the prompt in its own capitals, for a caller that already lower-cased the text. */
function asksOnlyToReport(promptText, written = promptText) {
  return remember('asksOnlyToReport', promptText, written === promptText ? '' : [written], () => asksOnlyToReportPass(promptText, written));
}
function asksOnlyToReportPass(promptText, written = promptText) {
  written = pluralWord(written);
  const plain = endBansAtOwnOrders(publicationScope(written).text).trim();
  if (plain.length > 600) return null;
  const clauses = neutralizeNonOrders(plain.toLowerCase().replace(new RegExp(NO_WRITE_AT_ALL.source, 'g'), ' ; ').replace(OWNERS_NEXT_STEP, ' ').replace(ASKING_KHONG, '')).split(/\s*(?:[;,!?\n()]|\s[-–/]\s|:\s|\.(?:\s+|$)|[—&]|\b(?:and|then|but|plus|also|so(?=\s+(?:that|we|i|you|it|they)\b)|va|roi|nhung(?!\s+gi\b))\b)\s*/).map((c) => c.trim()).filter(Boolean);
  const runs = clauses.some((c) => RUN_CHECK.test(c));
  if (!(runs || clauses.some((c) => STUDY.test(c))) || !clauses.some((c) => TELL.test(c))) return null;
  const asWritten = String(written ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd');
  const lower = asWritten.toLowerCase();
  const proper = (c) => { const i = lower.indexOf(c); return i > 0 && /[A-Z]/.test(asWritten[i]) && !/[.!?\n][^\S\n]*$/.test(asWritten.slice(0, i)) && /^\S+(?: \S+){0,3}$/.test(c); };
  let named = false; // the clause before this one still lists what is studied
  const harmless = (c) => {
    if (MORE_WORK.test(c)) return false;
    const second = named; named = STUDY.test(c);
    if (named || TELL.test(c)) return true;
    if (CONTINUES.test(c)) return true;
    if (NAMES_A_CHANGE.test(c)) return false;
    if (RUN_CHECK.test(c)) return true;
    named = second && (SECOND_NAME.test(c) || proper(c));
    return named;
  };
  if (!clauses.every(harmless)) return null;
  return runs ? 'run' : 'study';
}
// Without its marks "những" (the plural) looks like "nhưng" (but), which would split "báo lại những gì hỏng" in two.
const pluralWord = (text) => String(text ?? '').normalize('NFC').replace(/những/gi, 'các');
// "Which of the two? Do not change anything yet." — a whole sentence that bans every change, with nothing it leaves open ("anything else",
// "the code in b.js", "until the test fails") and beside it a question or a request for advice, never an order of its own.
const OWNER_LATER = String.raw`(?:\s*,?\s*(?:yet|for now|right now|now|please|at (?:this|the) (?:point|moment|stage)|(?:before|until|till) (?:i|we)\b[^.;,\n]*|(?:voi|nhe|nha|ca|het|luc nay|bay gio)|(?:truoc khi|cho (?:den|toi) khi|den khi|khi) (?:toi|minh|anh|em|chung toi)\b[^.;,\n]*))*`;
const WANTS_TO_KNOW = String.raw`(?:(?:just|only|chi|chi can)\s+)?(?:(?:tell me|let me know|show me|explain(?: to me)?)\s+(?:why|what|how|which|where)|(?:cho|noi|giai thich)(?:\s+(?:cho|toi|minh|anh|em|biet|ro)){1,3}\s+(?:vi sao|tai sao|nguyen nhan|cai gi|cach nao|o dau))`;
const BANS_EVERY_CHANGE = new RegExp(String.raw`(?:^|[.;!?\n,]|\band\b|\bbut\b|\bva\b|\bnhung\b)[^\S\n]*(?:please\s+|(?:tam thoi|hien tai)\s+)?(?:(?:do not|don'?t|don’t|must not|never)\s+(?:change|modify|edit|touch|alter|fix|repair)\s+(?:anything|(?:any|the|my)\s+(?:files?|code|source)|files|code)(?:\s+(?:of|in)\s+(?:the|this|my)\s+(?:project|repo(?:sitory)?|code ?base))?|(?:khoan(?:\s+hay)?|dung|chua|khong|khoan da|dung co)\s+(?:sua|khac phuc|doi|thay doi|chinh|chinh sua|dong vao|dung vao|cham vao)\s+(?:gi|(?:bat (?:cu|ky)\s+)?(?:file|code)(?:\s+(?:nao|gi))?))${OWNER_LATER}\s*(?=[.!?;\n]|,\s*(?:but\s+)?(?:which|what|why|how|cach nao|nen|${WANTS_TO_KNOW})\b|$)`);
const ASKS_FOR_ADVICE = /\?|\b(?:suggest|recommend|which (?:one|of)|what do you think|explain|compare|de xuat|goi y|khuyen|nen chon|so sanh|giai thich|phan tich)\b/;
const ORDER_SENTENCE = new RegExp(String.raw`${POLITE}(?:implement|apply|update|modify|add|create|ship|fix|repair|refactor|remove|delete|rename|replace|change|write|build|make|install|deploy|edit|move|optimi[sz]e|improve|set(?!\s+(?:out|forth)\b)|turn|switch|enable|disable|convert|extract|split|merge|migrate|upgrade|bump|swap|clean|sua|them|tao|xoa|doi|cap nhat|viet|cai|trien khai|chuyen|tach|gop|toi uu)\b(?!(?<=repair)\s+(?:shops?|orders?|jobs?|tickets?|status|costs?|history|requests?|kits?|services?|manuals?|guides?|reports?|logs?)\b)`);
const RUN_SENTENCE = new RegExp(String.raw`${POLITE}(?:run|execute|commit|push|publish|release|migrate|chay|phat hanh)\b`);
function bansEveryChange(plain) {
  const ban = BANS_EVERY_CHANGE.exec(plain); if (!ban) return false;
  const rest = `${plain.slice(0, ban.index)}\n${plain.slice(ban.index + ban[0].length)}`;
  // "Split or merge: which is better?" is a choice to advise on; a ban "until I confirm" also holds back the order before it.
  const now = (/\b(?:yet|(?:until|till|before) (?:i|we)|(?:toi|den|truoc) khi|voi)\b/.test(ban[0]) ? plain.slice(ban.index + ban[0].length) : rest)
    .replace(/[^.;!?\n]*\b(?:or|hay|hoac)\b[^.;!?\n]*\?/g, ' ');
  if (ASKS_FOR_ADVICE.test(plain)) return !now.split(/[;!?\n]|\.(?:\s+|$)|,?\s+(?:and then|then|roi)\s+/).some((c) => ORDER_SENTENCE.test(c.trim()));
  // "..., just tell me why it crashes": no question mark, so any clause that orders something keeps the order.
  return new RegExp(WANTS_TO_KNOW).test(rest) && !rest.split(/[;,!?\n]|\.(?:\s+|$)|\s(?:and|then|but|va|roi|nhung)\s/).some((c) => ORDER_SENTENCE.test(c.trim()) || RUN_SENTENCE.test(c.trim()));
}
export function declaredReadOnly(promptText, releasePolicy, written = promptText) {
  return remember('declaredReadOnly', promptText, [releasePolicy, written], () => declaredReadOnlyPass(promptText, releasePolicy, written));
}
function declaredReadOnlyPass(promptText, releasePolicy, written = promptText) {
  if (releasePolicy) return false;
  const plain = String(promptText ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (asksForAnswerOnly(plain) || bansEveryChange(plain) || asksOnlyToReport(promptText, written)) return true;
  if (!READ_ONLY_DECLARATION.test(plain)) return false;
  const text = neutralizeNonOrders(plain);
  const clauses = text.split(/(?:(?<!\s)\s+)?(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0])
    .filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause));
  return /\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|investigation|inventory|forensic|root cause|kiem tra|kiem ke|phan tich|dieu tra|doc log|tim hieu)\b/.test(text.replace(/\bread[\s_-]*only\b/g, 'task mode'))
    && !hasExplicitOrder(clauses)
    && !ordersChangeAcrossClauses(clauses);
}

const VERIFY_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:(?:keep|continue|tiep tuc)\s+)?(?:verify|re-?run|confirm|xac nhan|validate|double-?check|wait(?:ing)?|monitor|watch|cho(?=\s+(?:dung\s+)?(?:job|verifier|build|test|suite|gate|ci|run|task|ket qua|xong|output)\b))\b/;
const CHANGE_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:make|rebuild|redo|rewrite|restore|revert|correct|clean|patch|resolve|ensure|run(?!(?=[^.]*\b(?:tests?|suite|gate|checks?|lint|typecheck|pilot|smoke|e2e|verif\w*|vitest|jest|audit)\b)))\b/;
const BANS_TEST_RUNS = /\b(?:do not|don't|never|khong|dung)\s+(?:run|execute|chay)\s+(?:(?:any|more|additional|extra|them)\s+)*(?:tests?|checks?|verifications?)\b(?:\s+on\s+\w+)?/g;
const OWN_TARGET = /\b(?:yarn|npm|npx|pnpm|vitest|jest|pytest|node)\s+\S|\b(?:staging|ci|job|build|release(?!\s+notes?)|published|integration|e2e)\b/;
const bansTestRuns = (promptText) => {
  const plain = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const bans = plain.match(BANS_TEST_RUNS);
  return !!bans && !bans.some((ban) => /\bon\s+\w+$/.test(ban)) && !OWN_TARGET.test(plain.replace(BANS_TEST_RUNS, ' '));
};
export function isVerificationOnlyRequest(promptText) {
  return remember('isVerificationOnlyRequest', promptText, '', () => isVerificationOnlyRequestPass(promptText));
}
function isVerificationOnlyRequestPass(promptText) {
  const plain = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  const clauses = neutralizeNonOrders(plain).split(/(?:(?<!\s)\s+)?(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0]);
  return clauses.some((clause) => VERIFY_LEAD.test(clause)) && !hasExplicitOrder(clauses)
    && !clauses.some((clause) => CHANGE_LEAD.test(clause));
}

function neutralizeBannedLists(text) {
  const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin|commit|push)';
  const LIST = `${OP}(?:\\s*(?:,|/|\\band\\b|\\bor\\b|\\bva\\b|\\bhoac\\b|\\balso\\b)\\s*${OP})*`;
  const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
  const LIFT = /\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/;
  const span = new RegExp(`\\b(?:(?:forbidden|prohibited|banned)\\s*:\\s*${LIST}|${LIST}\\s*:?\\s*(?:(?:is|are|remains?|van|con)\\s+)?(?:both\\s+)?${BAN})\\b`, 'g');
  // Every span ends in or starts with a ban word; without one the list scan is quadratic for nothing.
  if (!new RegExp(BAN).test(text)) return text;
  return text.replace(span, (m, offset, whole) => {
    const start = Math.max(whole.lastIndexOf('.', offset), whole.lastIndexOf(';', offset), whole.lastIndexOf('\n', offset)) + 1;
    const stops = [whole.indexOf('.', offset + m.length), whole.indexOf(';', offset + m.length), whole.indexOf('\n', offset + m.length)].filter((i) => i >= 0);
    const end = stops.length ? Math.min(...stops) : whole.length;
    return LIFT.test(whole.slice(start, end)) ? m : ' ';
  });
}

const OWNER_CONTROL_HOOK_TEXT = /^\s*(?:UKit completion gate:|UKit handoff|\[ukit[-\w]*\]|<system-reminder|<task-notification)/i;
const OWNER_STOP_EN = /^(?:please\s+)?(?:stop|halt|pause|cancel|abort)(?:\s+(?:all|everything|execution|executing|work|working|now|immediately|here|this|the|current|session|run|task|tasks|handoff|processing))*$/;
const OWNER_STOP_VI = /^(?:(?:tam\s+)?(?:dừng|ngừng)|(?:tạm\s+)?(?:dừng|ngừng)|hủy|huỷ|tam\s+dung|tam\s+ngung|ngung|dung\s+(?:lai|thuc\s+thi|ngay)|huy)(?:\s+(?:thực\s+thi|thuc\s+thi|phiên\s+này|phien\s+nay|phiên|phien|lại|lai|ngay|ngay\s+lập\s+tức|tất\s+cả|tat\s+ca|mọi\s+thứ|moi\s+thu|việc|viec|công\s+việc|cong\s+viec|run|handoff|session|task))*$/;
// A stop phrase may be followed by a reinforcing tail that adds no instruction ("dừng lại, không làm gì nữa",
// "stop, do nothing more"). CLOSED token list on accent-folded text; any other word keeps the prompt a task.
const OWNER_STOP_TAIL = /^(?:(?:(?:khong|dung)\s+lam\s+gi(?:\s+(?:nua|them))?|(?:cho|doi)\s+(?:toi|da)|do\s+nothing(?:\s+(?:more|else))?|(?:do\s+not|don't|dont)\s+do\s+anything(?:\s+(?:else|more))?|(?:khong|dung)\s+(?:nua|them)|(?:do\s+not|don't|dont|khong|dung)\s+(?:continue|proceed|go\s+on|tiep\s+tuc|lam\s+tiep)|het|lai|di|nua|them|thoi|nhe|ngay|now|wait|please|and|va)(?:\s+|$))+$/;
const ownerStopWithTail = (first) => {
  const words = first.replace(/,/g, ' ').trim().split(/\s+/);
  if (words[0] === 'thôi' || words[0] === 'thoi') words.shift();
  for (let i = 1; i < words.length; i += 1) {
    const head = words.slice(0, i).join(' ');
    if (!OWNER_STOP_EN.test(head) && !OWNER_STOP_VI.test(head)) continue;
    const tail = words.slice(i).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    // G22: a repeated stop phrase is reinforcement too ("STOP, dừng lại ngay").
    if (tail && (OWNER_STOP_TAIL.test(tail) || OWNER_STOP_EN.test(words.slice(i).join(' ')) || OWNER_STOP_VI.test(words.slice(i).join(' ')))) return true;
  }
  return false;
};
const OWNER_CONTROL_TASK_WORD = /\b(?:fix|repair|implement|add|update|edit|write|create|deploy|redeploy|publish|commit|refactor|rewrite|install|sua|sửa|them|thêm|chay|chạy|cap nhat|cập nhật)\b|[\w-]+\/[\w.-]+/;
const OWNER_CONTROL_RESUME_ONLY = /^(?:(?:ok(?:ay)?|vang|vâng|uh|ừ)[\s,]+)?(?:continue|carry on|go on|keep going|resume|proceed|tiep tuc|tiếp tục|lam tiep|làm tiếp)(?:[\s,]+(?:đi|di|nhé|nhe|nha|please|now))?[\s,]*$/u;
const OWNER_CONTROL_TASK_LEAD = /^(?:(?:and\s+)?then|also|afterwards?|after that|next|now|sau do|sau đó|roi|rồi|va|và)(?![\p{L}\p{N}])|^(?:please\s+)?(?:fix|repair|implement|add|update|edit|write|create|run|deploy|redeploy|publish|commit|push|refactor|rewrite|install|build|sua|sửa|them|thêm|chay|chạy|trien khai|triển khai|cap nhat|cập nhật)(?![\p{L}\p{N}])/u;
// A STANDING POLICY states how the owner wants bugs handled in general ("luôn nhớ: có bug là phải fix ngay",
// "always remember: any bug must be fixed immediately, at its root cause"). It names no defect, so it owes no
// repro/root-cause contract. CLOSED GRAMMAR: the prompt is split into clauses and returns true ONLY if EVERY
// non-empty clause, whole and anchored (^...$), is one of the enumerated forms below, and at least one clause is
// a defect rule. No clause is skipped (only clauses of pure whitespace/punctuation are empty), no clause passes
// by "all its words are in a set", and no script is exempt: text in any alphabet that matches no form is an
// order. Any doubt returns false (a real bug order keeps its full evidence duty; a wrong release is the worse
// error). Global rejects first: concrete referent (path/identifier/quote/version/URL/exit code), a symptom
// statement, a deictic aimed at a present defect, no policy marker anywhere. The splitter (SP_CLAUSE_SPLIT)
// cuts on punctuation/newline ONLY and never contains a letter, so no connector word is dropped unjudged;
// "và" exists only inside form RC. Clause forms (judged on raw NFC text, accents exact, see below):
//   F1  MARK                                   a marker phrase alone ("luôn nhớ", "from now on", "nguyên tắc của tôi")
//   R1  [MARK] (có|thấy|gặp|phát hiện) DEF (là|thì) [phải|luôn] FIX ADV*
//   R2  [MARK] mọi DEF [là|đều] phải FIX ADV*
//   R3  [MARK] (any|every|each|all) DEF (must|should|shall|needs to|has to|gets) [be] FIX ADV*
//   R4  [MARK] bare-plural-DEF (must|should|shall|get) [be] FIX ADV*
//   R5  [MARK] no DEF [luôn] [là (tiêu chí|nguyên tắc|quy tắc|quan điểm) [của tôi]]       (nominal slogan)
//   RC  (R1|R2|R3|R4) và R6                                                              (rule và purpose)
//   R6  [phải] [tận root cause] để không (tái hiện|xảy ra|lặp lại) DEF nữa                 (purpose)
//   F3  MARK [vẫn] là phải FIX ADV*                   (marker REQUIRED; no defect word, no scope word anywhere)
//   F3p quan điểm của tôi [lần chạy này] vẫn là phải FIX ADV*                           (owner's exact opening)
//   F4  fix [trên ukit] không phải chỉ để pass [thôi] [đâu]                              (negated purpose)
//   F5  one fixed adverb phrase [nhé], or "nhé" alone ("ngay lập tức", "at its root cause", ...); reachable only after punctuation
//   V1/V2/V3 three enumerated product-rationale sentences ("ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác" ...)
// ADV* is ONE closed whole-phrase adverb (SP_PHRASE: "ngay lập tức", "triệt để", "at its root cause", ...),
// optionally followed by "nhé"; never a run of loose words.
// ACCENTS ARE NEVER FOLDED BEFORE MATCHING. The grammar is written once, in canonical accented spelling; spw()
// compiles each Vietnamese word to an exact alternation of (its fully unaccented form | its ONE canonical
// spelling). So "lập" and "lắp"/"lấp"/"lặp", "để" and "đè"/"đẻ", "thấy" and "thay"/"thầy", "nữa" and "nửa" are
// different words: an accented token that is not the canonical spelling matches nothing. A token with no
// diacritic still stands for the canonical word (unaccented typing keeps working). English words are ASCII
// literals, so "FİXED" or "fíx" match nothing. SP_CANONICAL lists every accented word the grammar uses.
const SP_FOLD = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const SP_ACCENTED = new Set();
const spw = (token) => {
  const t = token.normalize('NFC');
  const f = SP_FOLD(t);
  if (f === t) return t;
  SP_ACCENTED.add(t);
  return `(?:${f}|${t})`;
};
const sp = (phrase) => phrase.trim().split(/\s+/).map(spw).join('\\s+');
const spAny = (...phrases) => `(?:${phrases.map(sp).join('|')})`;
const SP_DEF = `(?:bugs?|${sp('lỗi')}|defects?|crash(?:es)?|errors?|exceptions?|broken|regressions?|failures?|failing|fails?)`;
const SP_DEF_PLURAL = `(?:bugs|${sp('lỗi')}|defects|crashes|errors|exceptions|regressions|failures)`;
const SP_FIXV = `(?:fix|fixed|fixes|fixing|${sp('sửa')}|${sp('khắc phục')}|${sp('xử lý')}|resolved?)`;
// Adverbs are a closed list of whole PHRASES, never a run of words: one primary phrase, then optionally "nhé".
const SP_PHRASE = spAny('ngay lập tức', 'ngay luôn', 'ngay', 'luôn', 'triệt để', 'tận gốc', 'hoàn toàn', 'tận root cause', 'tận root cáue',
  'at its root cause', 'at the root cause', 'at its root', 'immediately', 'right away', 'at once', 'properly', 'fully', 'completely', 'thoroughly');
const SP_ADVRUN = `(?:\\s+${SP_PHRASE})?(?:\\s+${sp('nhé')})?`;
const SP_MARK = `(?:${spAny('luôn nhớ', 'luôn luôn', 'từ giờ', 'từ nay', 'nguyên tắc', 'tiêu chí', 'quy tắc', 'quan điểm',
  'always remember', 'from now on', 'as a rule', 'my rule is', 'my policy is', 'my principle is')})(?:\\s+${sp('của tôi')})?`;
const SP_MARK_PFX = `(?:${SP_MARK}\\s+)?`;
// The enumerated clause forms (see the header comment). Every one is anchored at both ends. Connector words
// (và ...) exist ONLY inside the compound form RC below; the clause splitter never consumes a word.
const SP_R1 = `${SP_MARK_PFX}${spAny('có', 'thấy', 'gặp', 'phát hiện')}\\s+${SP_DEF}\\s+${spAny('là', 'thì')}\\s+(?:${spAny('phải', 'luôn')}\\s+)?${SP_FIXV}${SP_ADVRUN}`;
const SP_R2 = `${SP_MARK_PFX}${sp('mọi')}\\s+${SP_DEF}\\s+(?:${sp('là')}\\s+|${sp('đều')}\\s+)?${sp('phải')}\\s+${SP_FIXV}${SP_ADVRUN}`;
const SP_R3 = `${SP_MARK_PFX}(?:any|every|each|all)\\s+${SP_DEF}\\s+(?:must|should|shall|needs? to|has to|gets?)\\s+(?:be\\s+)?${SP_FIXV}${SP_ADVRUN}`;
const SP_R4 = `${SP_MARK_PFX}${SP_DEF_PLURAL}\\s+(?:must|should|shall|get)\\s+(?:be\\s+)?${SP_FIXV}${SP_ADVRUN}`;
const SP_R6 = `(?:${sp('phải')}\\s+)?(?:${spAny('tận root cause', 'tận root cáue')}\\s+)?${sp('để không')}\\s+${spAny('tái hiện', 'xảy ra', 'lặp lại')}\\s+${SP_DEF}\\s+${sp('nữa')}`;
const SP_CLAUSE_FORMS = [
  new RegExp(`^${SP_MARK}$`), // F1
  new RegExp(`^${SP_R1}$`), // R1
  new RegExp(`^${SP_R2}$`), // R2
  new RegExp(`^${SP_R3}$`), // R3
  new RegExp(`^${SP_R4}$`), // R4
  new RegExp(`^${SP_MARK_PFX}no\\s+${SP_DEF}(?:\\s+${sp('luôn')})?(?:\\s+${sp('là')}\\s+${spAny('tiêu chí', 'nguyên tắc', 'quy tắc', 'quan điểm')}(?:\\s+${sp('của tôi')})?)?$`), // R5
  new RegExp(`^(?:${SP_R1}|${SP_R2}|${SP_R3}|${SP_R4})\\s+${sp('và')}\\s+${SP_R6}$`), // RC: rule và purpose (owner's P2)
  new RegExp(`^${SP_R6}$`), // R6
  new RegExp(`^${SP_MARK}\\s+(?:${sp('vẫn')}\\s+)?${sp('là phải')}\\s+${SP_FIXV}${SP_ADVRUN}$`), // F3 (marker required)
  new RegExp(`^${sp('quan điểm của tôi')}(?:\\s+${sp('lần chạy này')})?\\s+${sp('vẫn là phải')}\\s+${SP_FIXV}${SP_ADVRUN}$`), // F3p
  new RegExp(`^fix(?:\\s+${sp('trên ukit')})?\\s+${sp('không phải chỉ để')}\\s+pass(?:\\s+${sp('thôi')})?(?:\\s+${sp('đâu')})?$`), // F4
  new RegExp(`^(?:${SP_PHRASE}(?:\\s+${sp('nhé')})?|${sp('nhé')})$`), // F5 (reachable only after punctuation)
  new RegExp(`^${sp('ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác')}$`), // V1
  new RegExp(`^${sp('ukit là sản phẩm quan trọng')}$`), // V2
  new RegExp(`^${sp('ukit hỗ trợ rất nhiều sản phẩm khác')}$`), // V3
];
// Folded key -> canonical accented spelling(s). One spelling per word; a word with two legitimate tone
// placements would list both here and in the grammar.
export const SP_CANONICAL = {};
for (const w of [...SP_ACCENTED].sort()) (SP_CANONICAL[SP_FOLD(w)] ||= []).push(w);
// The splitter splits on punctuation/newline ONLY. It must never contain a letter: a word consumed by a
// splitter is discarded unjudged. (Asserted by a test.)
export const SP_CLAUSE_SPLIT = /[.!?;:\n,]+/;
// Forms that state a defect rule: at least one clause must be one of them (R1-R5 and RC).
const SP_RULE_FORM_COUNT = 7;
const STANDING_POLICY_MARKER = /\b(?:luon nho|luon luon|tu gio|tu nay|nguyen tac|tieu chi|quy tac|quan diem|always remember|from now on|as a rule|my (?:rule|policy|principle) is)\b/;
const STANDING_POLICY_CONCRETE = /[`"“”«»]|https?:\/\/|www\.|\b\w+\(\)|[\w.-]+\/[\w.-]+|\b[\w-]+\.(?:m?js|cjs|jsx?|tsx?|json|md|sh|py|ya?ml|css|html?|go|rs|java|rb|php|sql|toml|txt|lock|log)\b|\b[a-z]+[A-Z]\w*|\b\w+_\w+|\b\w*Error\b|\bE[A-Z]{3,}\b|\bv?\d+\.\d+|\bexit\s*(?:code|status)?\s*:?\s*-?\d+|\bstack\b|\b\d{3,}\b/;
const STANDING_POLICY_SYMPTOM = /\b(?:bi loi|khong chay|khong hoat dong|hong|treo|sai|van con|chua (?:duoc )?(?:fix|sua)|crash(?:es|ed)?|(?:does ?n[o']?t|won'?t|is ?n[o']?t) work|(?:is|are) broken|fail(?:s|ed|ing)?)\b/;
const STANDING_POLICY_DEICTIC_ANYWHERE = /\b(?:the above|above|vua roi|hien tai|current(?:ly)?|dang|failing|following|ben tren|o tren)\b/;
export function isStandingPolicyPrompt(promptText = '') {
  const raw = squeezeRuns(promptText ?? '').trim();
  if (!raw || raw.length > 800 || STANDING_POLICY_CONCRETE.test(raw)) return false;
  // The global rejects (marker present, no symptom, no deictic) are deliberately lenient and run on a folded
  // copy; the clause forms below run on the RAW lowercase NFC text, where accents are exact. Nothing but
  // Latin combining marks and "đ" is ever removed from the folded copy, and the raw text is what is judged.
  const text = raw.toLowerCase().normalize('NFC').replace(/\s+/g, ' ');
  const folded = SP_FOLD(text);
  if (!STANDING_POLICY_MARKER.test(folded) || STANDING_POLICY_DEICTIC_ANYWHERE.test(folded) || STANDING_POLICY_SYMPTOM.test(folded)) return false;
  const clauses = text.split(SP_CLAUSE_SPLIT);
  let ruleClauses = 0;
  for (const clause of clauses) {
    const norm = clause.replace(/\s+/g, ' ').trim();
    // Only a clause that is empty after whitespace/ASCII punctuation is skipped. Anything else (a letter or
    // digit of any script, an emoji, a symbol) must match an enumerated form, else the prompt is not a policy.
    if (!norm.replace(/[\s!-/:-@[-`{-~]/g, '')) continue;
    const form = SP_CLAUSE_FORMS.findIndex((re) => re.test(norm));
    if (form < 0) return false;
    if (form >= 1 && form < SP_RULE_FORM_COUNT) ruleClauses += 1;
  }
  return ruleClauses > 0;
}

// A host-delivered peer (teammate/subagent/other-session) message: optional banner line, one or more CLOSED
// peer blocks, then nothing or (banner required) the host's own single-paragraph trailer, recognised by its
// stable lead words. Owner words anywhere else make it an owner prompt. A host wording change falls back to
// "not a peer prompt" (old routing), never to dropping owner text. Mirrors the early-exit check in skill-router.sh.
export function isPeerMessagePrompt(promptText = '') {
  const text = String(promptText ?? '').trim();
  const banner = /^Another Claude session sent a message:[ \t]*\r?\n/i;
  const bannered = banner.test(text);
  let rest = text.replace(banner, '').trim();
  const peerBlock = /^<(agent-message|teammate-message|cross-session-message)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*/;
  let blocks = 0;
  for (let m = peerBlock.exec(rest); m; m = peerBlock.exec(rest)) { rest = rest.slice(m[0].length); blocks += 1; }
  const trailer = /^(?:This came from another Claude session|That .other Claude session. is an agent working inside this same session)[^\r\n]{0,1500}$/i;
  return blocks > 0 && (rest === '' || (bannered && trailer.test(rest.trim())));
}

// A whole message that is a stop order in everyday words ("ok stop", "stop it", "dừng đã", "dung lai di", a reason
// after it). Closed vocabulary, anchored at both ends: any other word ("stop the server", "dừng lại ở bước 3",
// "dừng lại, sai rồi, làm lại") leaves the prompt to the readers below. It only adds stops, never lifts one.
const PLAIN_STOP_LEAD = String.raw`(?:ok(?:ay)?|oke|wait|hey|no|just|enough|thanks|thank you|please|pls|plz|i said|(?:can|could) you(?: please)?|you (?:can|may)|vâng|vang|ừ|thôi|thoi|khoan(?: đã| da)?|em|bạn)`;
const PLAIN_STOP_CORE = '(?:'
  + String.raw`(?:sto+p+|stpo|sotp)(?: (?:(?:it|that|this)(?!['’]s| is)|here|now|right now|right there|immediately|working|all work|all|everything|for now|what you(?: are|'re|’re) doing|doing that))*`
  + '|halt|pause|hold on|abort(?: (?:it|that|this|the task))?|cancel(?: (?:it|that|this|all|everything|the task))?'
  + String.raw`|do(?: not|n't|n’t) continue`
  + '|(?:(?:tạm|tam) )?(?:dừng|ngừng|ngưng)(?: (?:lại|laị|đã|đi|ngay|hết|tay|luôn|ở đây|làm việc|công việc(?: lại)?|(?:việc|task) (?:này|đó)(?: lại)?))*'
  + '|(?:tam )?dung (?:lai|da|ngay|viec nay)(?: (?:lai|da|di|ngay))*|tam dung|(?:tam )?ngung(?: (?:lai|da|di|ngay|het))*'
  + '|(?:đừng|dung) (?:làm|lam) (?:(?:tiếp|tiep) )?(?:nữa|nua)|(?:không|khong) (?:làm|lam) (?:nữa|nua)'
  + '|(?:huỷ|hủy|huy)(?: (?:đi|di|hết|het|task này|task nay))+'
  + ')';
const PLAIN_STOP_TAIL = String.raw`(?:đi|di|đã|em|nha|nhé|nhe|ngay|lại|lai|giúp(?: (?:anh|tôi|mình))?|giup(?: (?:anh|toi|minh))?|giùm(?: anh)?|please|pls|plz|now|thanks|thank you|wait(?: for me)?|(?:đợi|chờ|doi|cho) (?:anh|tôi|toi)|don't do anything else)`;
// The only reasons a stop may carry: busy, thinking, leaving, "this is wrong". Nothing may follow one; a correction or
// any other sentence is left to the readers below.
const PLAIN_STOP_REASON = String.raw`(?:(?:because|since|vì|vi|tại vì|tại vi|tại do) )?(?:(?:this|that|it)(?: is|['’]s) wrong|i(?:'m| am|’m) (?:busy|thinking|leaving)|i (?:need|have) to (?:think|go)|sai(?: (?:rồi|roi|hướng(?: rồi)?|huong(?: roi)?))?|(?:anh|tôi|toi|mình|minh) (?:(?:bận|ban)(?: (?:rồi|roi))?|(?:đi|di) (?:đây|họp|ăn|ngủ)))`;
// The stop words are read once, longest first and never given back: "đi", "lại" and "now" also stand in the tail list,
// and two ways to read each of them made a long repeated order take seconds.
const plainStopCore = (name) => `(?=(?<${name}>${PLAIN_STOP_CORE}))\\k<${name}>`;
const PLAIN_STOP = new RegExp(`^(?:${PLAIN_STOP_LEAD}[ ,!.]+)*${plainStopCore('first')}(?:[ ,!.]+(?:${PLAIN_STOP_TAIL}|${plainStopCore('again')}))*(?:[ ,;!.]+${PLAIN_STOP_REASON})?[ .!]*$`, 'u');
function isPlainStopOrder(raw) {
  if (raw.length > 200) return false;
  const text = raw.toLowerCase().replace(/[ \t]+/g, ' ');
  // "can you stop?" is an order put politely; every other question stays a question.
  return PLAIN_STOP.test(/^(?:can|could) you /.test(text) ? text.replace(/\s*\?+$/, '') : text);
}

function baseOwnerControl(promptText = '') {
  const raw = squeezeRuns(promptText ?? '').normalize('NFC').trim();
  // Text shape is never provenance here: an envelope-first/banner-first text already yields kind null because
  // OWNER_STOP_EN/VI are anchored on the first lead (proved 0 diffs vs the former isPeerMessagePrompt guard).
  if (!raw || OWNER_CONTROL_HOOK_TEXT.test(raw)) return { kind: null };
  const stripped = raw.replace(/^[\s*#_-]+/, '');
  if (/^[>"'`\u201c\u2018]/.test(stripped)) return { kind: null };
  if (isPlainStopOrder(stripped)) return { kind: 'stop' };
  const sentences = stripped.split(/[.!?\n]/);
  const [lead, ...rest] = sentences[0].split(/[:;]/);
  const first = lead.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!first || first.length > 80) return { kind: null };
  if (OWNER_CONTROL_TASK_WORD.test(rest.join(' ').toLowerCase())) return { kind: null };
  if (!OWNER_STOP_EN.test(first) && !OWNER_STOP_VI.test(first) && !ownerStopWithTail(first)) return { kind: null };
  const nextIndex = sentences.findIndex((part, i) => i > 0 && part.trim());
  const next = nextIndex > 0 ? sentences[nextIndex].trim().toLowerCase() : '';
  if (OWNER_CONTROL_TASK_LEAD.test(next)) return { kind: null };
  // A bare resume word is an order only as a statement: "stop. continue? no" stays STOP.
  const nextEnd = nextIndex > 0 ? stripped.charAt(sentences.slice(0, nextIndex + 1).join('.').length) : '';
  if (nextEnd !== '?' && OWNER_CONTROL_RESUME_ONLY.test(next)) return { kind: null };
  return { kind: 'stop' };
}

// The whole message is a stop and nothing else.
const WHOLE_STOP = /^(?:(?:ok(?:ay)?|wait|hey|vâng|vang|ừ|thôi|thoi|hold on|no,)[ ,]+)*(?:(?:please )?stop(?: (?:it|that|please|here|now|all work))*|pause|hold on|(?:tạm )?(?:dừng|ngưng|ngừng)(?: (?:tay|lại|hết))?|(?:tam )?dung lai|dừng tay|đừng làm nữa|dung lam nua)(?:[ ,]+(?:đi|di|em|nha|nhé|ngay|đã|please|now|wait(?: for me)?|(?:đợi|chờ|doi|cho) anh|don't do anything else))*[ .!]*$/u;
// One sentence: a stop, a joiner and one ban on an action ("stop, do not touch the docs"). Closed on both sides: the stop
// words carry no object ("stop using X", "stop the server", "don't stop", "stop when ...") and nothing follows the ban
// that could order more work.
const STOP_WITH_BAN = /^(?:(?:ok(?:ay)?|wait|hey)[ ,]+)*(?:(?:please )?stop(?: (?:now|here|everything))?|halt|pause|(?:tạm )?(?:dừng|ngưng|ngừng)(?: (?:lại|ngay))?|dung lai(?: ngay)?)(?: (?:đi|nhé|nha))?(?: ?[,:;] ?(?:(?:and|và|va) )?| [-–—] | (?:and|và|va) )(?:(?:do not|don['’]t|never) (?:touch|edit|change|modify|write|create|delete|remove|run|push|publish|deploy|commit|release|merge|install|continue|proceed|start)|(?:không được|đừng|cấm) (?:sửa|xóa|xoá|đụng|chạy|đổi|push|publish|deploy|commit|merge|làm|tiếp tục|ghi|viết|tạo|cài))(?![\p{L}\p{N}])(?<rest>.*)$/u;
const ORDERS_MORE = /[,;:!?\n]|\. |(?<![\p{L}])(?:but|then|instead|and|so|just|only|except|worry|wait|keep|continue|resume|nhưng|rồi|và|thì|mà|chỉ|tiếp)(?![\p{L}])/u;
export function classifyOwnerControl(promptText = '') {
  const result = baseOwnerControl(promptText);
  // A reading from the closed lists is final. All this wrapper adds is a message that is nothing but a stop.
  if (result.kind !== null) return result;
  const text = squeezeRuns(promptText ?? '').normalize('NFC').trim().toLowerCase().replace(/[ \t]+/g, ' ');
  const rest = STOP_WITH_BAN.exec(text.replace(/[ .!]+$/, ''))?.groups.rest;
  return WHOLE_STOP.test(text) || (rest !== undefined && !ORDERS_MORE.test(rest)) ? { ...result, kind: 'stop' } : result;
}

export function classifyTaskSemantics(input = {}) {
  return analyzeTaskIntent(input).semantic;
}

// A sentence led by an inspection verb whose object is an interrogative clause ("review how the publish and
// deploy flow works", "explain why update failed") describes behaviour; none of its coordinated fragments is an
// order. Collapse it to its lead verb so "and"/"then" splitting cannot promote a fragment to an imperative.
// The collapse stops at "then" or at any coordinator (and/also/comma/roi) followed by an action verb, so an order
// coordinated after the question stays visible; an action word used as a compound-noun modifier ("deploy flow") is not.
const INSPECTION_SENTENCE = /(^|[;\n]|\.\s+)([\s*+•>\d.)-]*(?:(?:please|just|hay|vui long|now|also)\s+)*)(audit|inspect|review|analy[sz]e|explain|investigate|read|kiem tra|phan tich|dieu tra)\s+(?:(?:again|carefully|exactly)\s+)?(?:how|what|why|whether|when|where|which|ra sao|the sao|tai sao)\b[^;\n]*?(?=\.(?:\s|$)|[;\n]|$|\s*,?\s*(?:and\s+)?then\b|(?:(?:\s*,\s*(?:(?:and|then|also|but|roi|va|nhung)\s+)*|\s+(?:and|then|also|but|roi|va|nhung)\s+(?:(?:and|then|also)\s+)*)(?:(?:also|now|please|just|finally|afterwards|after that|next|later|eventually|lastly)\s+)*(?:deploy|redeploy|publish|push|fix|commit|release|ship|restart|apply|implement|edit|modify|update|tag|merge|rebase|refactor|rewrite|patch|delete|remove|run|add|build|create|revert|install|migrate|write|change|set|enable|disable|drop|reset|clean|git|npm|yarn|sua|sửa|phat hanh|xoa)\b(?!\s+(?:flow|flows|step|steps|process|processes|pipeline|pipelines|script|scripts|command|commands|logic|path|paths|stage|stages|workflow|workflows|phase|phases|routine|routines|mechanism|handler|handlers|procedure|procedures|policy|policies|lifecycle|sequence|job|jobs|task|tasks|mode|modes|gate|gates)\b)))/gi;
const collapseInspectionSentences = (text) => text.replace(INSPECTION_SENTENCE, (_m, head, lead, verb) => `${head}${lead}${verb}`);

function actionableClauses(promptText) {
  return remember('actionableClauses', promptText, '', () => actionableClausesPass(promptText));
}
function actionableClausesPass(promptText) {
  const text = neutralizeBannedLists(neutralizeNonOrders(collapseInspectionSentences(String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase())));
  const clauses = text.split(/(?:(?<!\s)\s+)?(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b(?=\s+(?:redeploy|deploy|restart|khoi dong lai|trien khai)\b)|(?:\b(?:xong(?:\s+roi)?(?:\s+thi)?|roi|thi)\b)(?=\s+(?:npm\s+)?(?:publish|release)\b)|\b(?:roi|sau do|xong)\b(?=\s+(?:commit|push)\b)(?<=\b(?:commit|push|fix|sua|implement)\b[^.;,\n]{0,60}?(?:roi|sau do|xong))|\b(?:roi|sau do)\b(?=\s+(?:commit|push)\b(?![^.;,\n]{0,60}?(?:\?|\bchua\b)))(?<=(?:^|[.;,\n])(?:(?!\b(?:khong|chua|dung|neu|khi|do not|don't|never|if|when)\b)[^.;,\n]){0,60}?\b(?:them|tao|viet|add|update|create|remove)\b[^.;,\n]{0,60}?(?:roi|sau do)))\s*/);
  const actionable = clauses.map((clause) => clause.split(/\bwithout\b/)[0]).filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause)
    && !/^[\s*+•>\d.)-]*(?:(?:please|just|hay|vui long|now|also)\s+)*(?:audit|inspect|review|analyze|analyse|explain|read|kiem tra|phan tich)\b/.test(clause)
    // A fragment led by a subordinator continues the previous clause's predicate ("…, including source
    // fixes F-3" is prose about the past, never a new imperative).
    && !/^[\s*+•>\d.)-]*(?:including|such as|e\.g\.|i\.e\.|via|per)\b/.test(clause));
  return { text, clauses, actionable };
}

// Positive additive-order signal (add/create/bo sung ... <code or test artifact>) for callers that must not treat the
// classifier's CODE_IMPLEMENTATION default as an order (a bare "ok" is that default, not a change order).
// A clause that LEADS with a change verb outside the base mutation list is an order too (delete/remove/rename/drop included): "Optimize the getOrders
// query", "Extract the validation logic into a helper", "Tối ưu tốc độ load trang chủ". Without it these were stamped
// read-only, and the Stop gate released a turn that never made the change. Only the clause lead counts, so
// "how would you optimize it?" or "don't move anything" stay non-orders.
// "chuyển cho handoff-create" hands a document over and "góp ý" is feedback: neither is a change order.
// A clause that leads with a change verb. "Extract the tables from the report" reads data out; only "extract X into/to Y"
// (the code refactor) is a change.
const isChangeOrderClause = (clause) => CHANGE_ORDER_LEAD.test(clause)
  && !(/^[-*+\u2022>\d.)\s]*(?:(?:please|pls|now|also|first|then)\s+)*extract\b/.test(clause) && !/\b(?:into|to)\b/.test(clause));
const CHANGE_ORDER_LEAD = /^(?:[-*+\u2022>\d.)\s]*)(?:(?:please|pls|hay|vui long|now|also|first|then|giup (?:minh|toi|em))\s+)*(?:optimi[sz]e|improve|extract|split|move|convert|port|upgrade|downgrade|bump|migrate|rewrite|replace|swap|enable|disable|increase|decrease|reduce|raise|lower|revert|rework|restructure|consolidate|simplify|speed\s+up|clean\s+up|toi uu|nang cap|ha cap|cai thien|tach|gop(?! y\b)|chuyen(?! cho\b)|bo sung|viet lai|don dep|tang toc|delete|remove|rename|drop(?!\s+(?:me|us|a\s+(?:line|note|message))\b)|erase|wipe|purge|uninstall|discard)\s+(?!(?:on|forward|ahead|along|nhe|nha|di|thoi|roi|duoc khong|khong)\b)(?!(?:nothing|none)\b|no(?=\s|$|[,.;!?]))(?=\S)/;
// A Vietnamese change verb leading a clause or following "rồi / sau đó / xong / thì / và" is an order, even in a clause led by
// "kiểm tra" (which actionableClauses drops) or next to a read word such as "debug": "Tắt cờ debug trong src/a.js",
// "Kiểm tra src/a.js rồi sửa lỗi". A banned or asked clause ("không sửa gì", "có nên tắt ... không?") orders nothing.
// "Tạo timeline/báo cáo …" makes a report, not a change (the omp stall investigation prompt stays READ_ONLY).
const VI_ORDER_IN_CLAUSE = /(?:^[\s*+•>\d.)-]*|\b(?:roi|sau do|xong|thi|va)\s+)(?:(?:hay|giup(?: (?:minh|toi|em|anh))?|vui long|nho)\s+)*(?:sua|them|xoa|bo sung|(?<!\btom )tat(?! ca\b)|bat(?! (?:dau|buoc|ky|ki)\b)|thay(?! vi\b)|tao(?! (?:(?:mot|cac|ban) )?(?:timeline|bao cao|report|tom tat|summary|danh sach|ke hoach|plan|so do|bieu do|diagram)\b)|chinh|cap nhat|chuyen|tach|gop|khac phuc|toi uu|nang cap|ha cap|go bo|loai bo|cai dat|viet lai)(?:\s+(?=\S)|\s*$)/;
const VI_ORDER_BAN = /\b(?:khong|dung|chua|do not|don't|never|co nen|nen khong)\b|\?/;
// Any change or run word in the whole prompt keeps a Vietnamese "xem/đọc/giải thích" lead from making it read-only.
const VI_READ_CHANGE_WORD = /\b(?:implement|fix|refactor|modify|edit|write|update|add|create|build|make|install|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat|thay|bo sung|lam|bat|(?<!\btom )tat|chuyen|gop|tach|dat|khac phuc|nang cap|ha cap|go bo|loai bo|don dep|toi uu|commit|push|deploy|publish|release|chay|run)\b/;
export function ordersAdditiveChange(promptText = '') {
  return actionableClauses(publicationScope(promptText).text).actionable
    .some((clause) => ADDITIVE_ORDER_LEAD.test(clause) || CHANGE_ORDER_LEAD.test(clause));
}

const EVERY_SCHEDULE = /\b(?:cancel|delete|remove|huy|xoa)\s+(?:(?:all|every)\b|(?:tat ca|toan bo|het)\b)|\b(?:all|every|tat ca|toan bo)\s+(?:(?:the|of the|my|scheduled|cron|recurring|cac)\s+)*(?:crons?|jobs?|schedules?|wakeups?|lich)\b|\b(?:crons?|jobs?|wakeups?)\s+(?:het|di het)\b/;
const STATE_OBJECT = /\b(?:shells?|jobs?|process(?:es)?|pids?|agents?|subagents?|wakeups?|tien trinh|tac vu nen|background (?:tasks?|work)|crons?)\b/;
const STATE_LEAD = /\b(?:check|inspect|list|stop|cancel|kill|terminate|revoke|reclaim|kiem tra|liet ke|xac dinh|huy|thu hoi|ket thuc)\b/;
const STATE_ACTION = /\b(?:stop|cancel|kill|terminate|revoke|reclaim|dung|huy|thu hoi|ket thuc)\b/;
function statePlain(promptText) {
  return squeezeRuns(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u0111\u0110]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
}
export function isStateOperationRequest(promptText = '') {
  const plain = statePlain(promptText);
  if (!/\b(?:running|still|live|background|wakeups?|pids?|hung|stuck|orphan\w*|leftover|reclaim|chay|nen|treo|con sot|\d+\s+(?:shells?|jobs?|agents?|subagents?|process(?:es)?)|(?:job|task|shell|agent)\s+(?:id\s+)?[a-z0-9]*\d[a-z0-9]{5,})\b/.test(plain)) return false;
  return plain.split(/[;!?\n]+|[.:](?=\s|$)/).some((clause) => {
    const lead = clause.match(STATE_LEAD);
    if (!lead) return false;
    // A clause whose verb is negated ("khong tu kill process", "do not stop the job") states a boundary, not an
    // order to inspect or stop state. Only a negator BEFORE the verb counts: "stop X; do not ..." stays an order.
    if (/\b(?:khong|do not|don't|never|not)\b/.test(clause.slice(0, lead.index))) return false;
    const after = clause.slice(lead.index + lead[0].length);
    const near = after.match(/^(?:\s+[\p{L}\p{N}_-]+){0,5}?\s+/u);
    const window = after.split(/\s+/).slice(0, 7).join(' ');
    return near !== null && STATE_OBJECT.test(window);
  });
}

export function stateOperationShape(promptText = '') {
  const plain = statePlain(promptText);
  const unquoted = plain.replace(/`[^`\n]*`|"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, ' ');
  const targets = [...new Set((unquoted.match(/(?<![\w-])[a-z]*\d[a-z0-9]{7,}\b/g) || []).filter((id) => /[a-z]/.test(id)))].slice(0, 8);
  let conditional = false;
  let gated = false;
  const action = plain.split(/[;!?\n]+|[.:](?=\s|$)|,\s*/).some((raw) => {
    const clause = raw.replace(/^[\s*\-\d.)]+/, '').trim();
    if (!clause) return false;
    const conditionLead = /^(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/.test(clause);
    if (!conditionLead && /\b(?:khong|do not|don't|never|not)\b/.test(clause)) return false;
    if (/\b(?:cho phep|allow(?:ed|s)?|permit(?:ted)?|authori[sz]ed?|you may|may stop|duoc phep)\b/.test(clause)) { gated = false; return false; }
    const head = clause.split(/\s+/).slice(0, 3).join(' ');
    if (/\b(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/.test(clause)) {
      const leadsWithCondition = /^(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/.test(clause);
      const preCondition = leadsWithCondition ? '' : clause.split(/\b(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/)[0].trim();
      if (preCondition && /\b(?:and|va|then|roi)\s+(?:stop|cancel|kill|terminate|revoke|reclaim|dung|huy|thu hoi|ket thuc)\b/.test(preCondition)) { conditional = true; return false; }
      const consequent = leadsWithCondition ? (/\s(?:then|thi)\s/.test(clause) ? clause.split(/\s(?:then|thi)\s/).pop() : '') : clause;
      if (STATE_ACTION.test(consequent.split(/\s+/).slice(0, 3).join(' '))) { conditional = true; return false; }
      gated = leadsWithCondition && !STATE_ACTION.test(consequent);
      return false;
    }
    const wasGated = gated;
    gated = false;
    const stops = (wasGated ? STATE_ACTION.test(clause) : STATE_ACTION.test(head)) && (wasGated || STATE_OBJECT.test(clause));
    if (stops && wasGated) { conditional = true; return false; }
    return stops;
  });
  return { action, conditional: conditional && !action, targets };
}

function classifySemanticText(input = {}) {
  const semantic = classifySemanticCore(input);
  if (semantic.taskKind !== 'READ_ONLY' || semantic.conditionalObligations || semantic.publication || !isStateOperationRequest(input.promptText)) return semantic;
  const { verificationOnly: _verification, statusReport: _status, ...rest } = semantic;
  const shape = stateOperationShape(input.promptText);
  return { ...rest, stateVerification: true, ...(shape.action ? { stateAction: true } : shape.conditional ? { stateConditionalStop: true } : {}), ...(shape.targets.length ? { stateTargets: shape.targets } : {}) };
}

// Clauses that order a plain change keep a git+deploy prompt a code task; history/receipt bookkeeping does not.
const PLAIN_CHANGE_VERB = /\b(?:add|change|remove|delete|bump|rename|update|fix(?:es)?|edit|modify|implement|refactor|create|write|replace|set|toggle|enable|disable|upgrade|install|them|bo sung|xoa|(?<!thay )doi(?!\s+chieu)|sua|tao|viet|chinh|cap nhat)\b/;
const HISTORY_OBJECT = /\b(?:release(?:\s+history)?|lich su release|receipts?|worklog|ledger|status)\b/;
const AUTH_EXCLUSION = /\b(?:khong cap phep|not authori[sz]e\w*|does not authori[sz]e|khong duoc phep)\b[^.]*\./g;
const NON_DOC_TARGET = /\b(?:tests?|code|source|ma nguon|functions?|ham|endpoints?|api|routes?|scripts?|database|db|schema|tables?|dockerfile|makefile|config(?:uration)?|cau hinh|environment|package|dependenc(?:y|ies)|publish|deploy|restart|run|chay|yarn|npm|pnpm|git|commit|push|build|install|helpers?|modules?|class(?:es)?|components?|hooks?|lint|handlers?|parsers?|bugs?|crash\w*|prs?|pull request|prod|production|staging|cron|process(?:es)?|server|service|users?|customers?)\b|[\w-]+\.(?!md\b|txt\b)[a-z][a-z0-9]{0,4}\b|(?:^|\s)\.?[\w-]+\/[\w./-]+/;
// Action verbs that, inside a docs clause, order something besides the docs edit ("update docs/x.md to fix ...").
const ACTION_VERB = /\b(?:implement|fix(?:es)?|apply|refactor|modify|add|build|make|remove|delete|rename|replace|change|set|bump|rewrite|correct|resolve|patch|optimi[sz]e|upgrade|merge|tag|upload|send|migrate|enable|disable|cancel|kill|reboot|rollback|roll out|go live|flip|verify|ship|launch|do|execute|proceed|handle|finish|complete|continue|go ahead|take care|wire|clean|sua|them|xoa|doi|bo sung|cai|lam|thuc hien|xu ly|tiep tuc|hoan thanh)\b/;
function classifySemanticCore({ promptText = '', targetFile = '' } = {}) {
  const rawPrompt = String(promptText ?? '');
  promptText = publicationScope(rawPrompt).text;
  const releaseText = String(promptText).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const preflight = releaseText.match(/\b(?:yarn\s+release:verify|npm\s+run\s+release:verify)\b/)?.[0];
  const releasePolicy = preflight && /\b(?:if|neu|only when|only if)\b[^\n.;]*(?:pass|go)\b[^\n.;]*(?:release|publish)\b/.test(releaseText)
    && /\b(?:fail|no-go)\b[^\n.;]*(?:do not publish|don't publish|no publish|khong publish|khong npm publish)\b/.test(releaseText)
    ? { kind: 'conditional-release', preflight } : null;
  const { text, clauses, actionable } = actionableClauses(promptText);
  if (ordersPublicationText(promptText)) {
    const implementation = hasExplicitOrder(clauses.filter((clause) => !/\b(?:release|publish)\b/.test(clause)));
    const remaining = clauses.filter((clause) => !ordersPublicationText(clause) && !/\b(?:release|publish)\b/.test(clause)).join('; ');
    const base = remaining.trim() ? classifySemanticCore({ promptText: remaining, targetFile }) : {};
    delete base.verificationOnly;
    delete base.statusReport;
    return { ...base, taskKind: implementation ? 'MIXED' : 'OPERATIONAL', publication: true, ...(releasePolicy ? { releasePolicy } : {}) };
  }
  if (!/[a-z0-9]/.test(text)) return { taskKind: 'READ_ONLY' };
  if (declaredReadOnly(promptText, releasePolicy, rawPrompt)) return { taskKind: 'READ_ONLY', ...(isVerificationOnlyRequest(promptText) && !bansTestRuns(promptText) ? { verificationOnly: true } : asksOnlyToReport(promptText, rawPrompt) === 'run' ? { statusReport: true } : {}) };
  const sourceOrder = actionable.some((clause) => /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause)
    && /\b(?:source|code|logic|scheduler|implementation|ma nguon)\b|\.[cm]?[jt]sx?\b/.test(clause));
  const codeChangeVerb = actionable.some((clause) => !/^(?:run\s+|execute\s+)?git\s+/.test(clause) && /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause));
  const scopedArtifact = String(promptText).match(/(?:^|\s)((?:docs\/|reports\/)[A-Za-z0-9_./-]+\.(?:md|txt))(?=\s|[.,;:]|$)/)?.[1];
  // The scoped text is lowercased; keep the prompt's own casing so the artifact resolves on case-sensitive disks.
  const reportArtifact = scopedArtifact && ([...rawPrompt.matchAll(/(?:docs|reports)\/[A-Za-z0-9_./-]+\.(?:md|txt)/gi)]
    .map((match) => match[0]).find((candidate) => candidate.toLowerCase() === scopedArtifact) || scopedArtifact);
  // DOCUMENTATION_OUTPUT only when EVERY actionable clause is doc-only (whitelist, fail safe): a clause naming a
  // docs/ or reports/ .md/.txt file may carry only doc wording beside it; a clause naming none may contain only
  // connector/doc-noun words. Any other word (a verb, a code/config/release/operation target) keeps the code or
  // operation contract.
  const DOC_PATH = /(?:^|\s)(?:docs|reports)\/[a-z0-9_./-]+\.(?:md|txt)\b/g;
  const DOC_WORD = /^(?:a|an|the|this|that|these|those|new|full|short|brief|detailed|current|updated|final|draft|clear|concise|for|of|in|into|on|to|at|from|with|about|as|by|please|just|also|only|now|then|it|its|our|my|same|section|sections|report|reports|analysis|document|documents|documentation|doc|docs|plan|plans|planning|guide|guides|notes|note|design|spec|readme|changelog|runbook|summary|overview|proposal|roadmap|checklist|describe|describing|explain|explaining|document|documenting|summari[sz]e|summari[sz]ing|cover|covering|list|listing|record|recording|outline|outlining|write|create|save|draft|update|edit|revise|refresh|amend|viet|tao|luu|soan|lap|cap|nhat|chinh|sua doi|tai|lieu|ke|hoach|bao|cao|phan|tich|huong|dan|ghi|chu|cho|ve|vao|trong|cua|va|mot|cac|nhung|ban|moi|day|du|chi|tiet|v?\d+(?:\.\d+)*|[^a-z0-9]+)$/;
  // An ordering noun (release/migration/deployment/rollout/upgrade) is prose only as the modifier of a doc noun
  // ("release notes", "migration guide"); bare, it is an order ("…and release", "write the migration").
  const DOC_NOUN = '(?:notes?|guides?|plans?|docs?|documents?|documentation|reports?|summary|overview|checklist|runbook|tai lieu|ke hoach|huong dan|ghi chu|bao cao)';
  const docWordList = (fragment) => fragment
    .replace(new RegExp(`\\b(?:release|migration|deployment|rollout|upgrade|trien khai|complete|comprehensive|thorough|step-by-step)\\s+(?=${DOC_NOUN}\\b)`, 'g'), ' ')
    .replace(/\b(tai lieu|ke hoach|huong dan|bao cao)\s+(?:trien khai|nang cap|phat hanh|di chuyen)\b/g, '$1')
    .split(/\s+/).filter(Boolean).every((word) => DOC_WORD.test(word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')) || !/[a-z0-9]/.test(word));
  const docWordsOnly = (fragment) => docWordList(fragment)
    // A doc verb must name a doc noun: a bare "write"/"update" (its object neutralized, e.g. "write the fix") orders
    // something unnamed and keeps the code contract.
    && (!/\b(?:write|create|save|draft|update|edit|revise|refresh|amend|viet|tao|luu|soan|lap|cap nhat|chinh)\b/.test(fragment)
      || /\b(?:reports?|analysis|documents?|documentation|docs?|plans?|planning|guides?|notes?|design|spec|readme|changelog|runbook|summary|overview|proposal|roadmap|checklist|tai lieu|ke hoach|bao cao|phan tich|huong dan|ghi chu)\b/.test(fragment));
  // Free subject-matter prose is allowed only after a describe/explain lead ("to describe how to handle errors"),
  // and only up to the next coordinator: whatever follows plus/once/as well as/parentheses/colon/dash must itself
  // be doc words, so "describe X plus revert main" keeps the code contract.
  const DESCRIBE_LEAD = /\b(?:describe|describing|explain|explaining|document|documenting|cover|covering|list|listing|summari[sz]e|summari[sz]ing|outline|outlining|record|recording|mo ta|giai thich)\b/;
  const PROSE_BREAK = /\b(?:plus|as well as|along with|together with|once|after|before|also|first|afterwards|sau khi|truoc khi|dong thoi)\b|[()[\]{}&+:]|\s-\s/;
  const INSPECTION_LEAD = /^[\s*+•>\d.)-]*(?:(?:please|just|hay|vui long|now|also|first)\s+)*(?:investigate|inspect|review|audit|analy[sz]e|check|debug|trace|look into|read|study|kiem tra|phan tich|dieu tra|tim hieu|xem)\b/;
  const docOnly = actionable.length > 0 && actionable.every((clause) => {
    const rest = clause.replace(DOC_PATH, ' ');
    // A docs clause is whitelist-only (the path is its doc noun): every word before a describe/explain lead must be
    // a doc word; after the lead, subject-matter prose is free up to the next coordinator, and each coordinated tail
    // must again be doc words only ("update docs/x.md plus revert main", "…: revert main" keep the code contract).
    if (rest !== clause) {
      const lead = DESCRIBE_LEAD.exec(rest);
      if (!lead) return docWordList(rest);
      const [prose, ...tails] = rest.slice(lead.index).split(PROSE_BREAK);
      return docWordList(rest.slice(0, lead.index)) && !NON_DOC_TARGET.test(prose) && tails.every((tail) => docWordList(tail));
    }
    // A read-only inspection clause ("investigate logs", "review the crash") feeds the report; it orders nothing.
    // Every coordinated segment must itself be inspection-only or doc words only, so "investigate logs and write
    // the fix" / "xem log roi cap nhat code" keep the code contract (write/update verbs are not in ACTION_VERB).
    if (INSPECTION_LEAD.test(rest)) {
      return rest.split(/\b(?:and|then|roi|va|sau do)\b|[,;:]/).every((segment) => (INSPECTION_LEAD.test(segment)
        ? !ACTION_VERB.test(segment) && !/\b(?:write|create|update|edit|modify|cap nhat|viet|tao)\b/.test(segment)
        : docWordsOnly(segment)));
    }
    return docWordsOnly(rest);
  });
  const documentation = docOnly && !sourceOrder && reportArtifact
    && (actionable.some((clause) => clause.replace(DOC_PATH, ' ') !== clause && /\b(?:update|edit|modify|cap nhat|chinh)\b/.test(clause))
      || (actionable.some((clause) => /\b(?:write|create|save|viet|tao|luu|soan|lap)\b/.test(clause))
        && /\b(?:report|bao cao|analysis|phan tich|document(?:ation)?|tai lieu|ke hoach|plans?|guide|huong dan|notes|ghi chu|design|spec|readme|changelog|runbook)\b/.test(text.replace(/\S*\/\S*\.(?:md|txt)\b/g, ' '))));
  const hasOperationId = /\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/.test(text);
  const cronOperation = actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy|ensure|dam bao)\b/.test(clause)
    && /\bcron\b|scheduled\s+(?:cron\s+)?(?:task|job)|tac vu\s+(?:cron|dinh ky)/.test(clause))
    && (!codeChangeVerb || hasOperationId);
  // Pure per clause and asked once by runtimeClause and once by gitClause for every clause; compute each clause once.
  const operationNotOrderedMemo = new Map();
  const operationNotOrdered = (clause) => {
    if (!operationNotOrderedMemo.has(clause)) operationNotOrderedMemo.set(clause, operationNotOrderedUncached(clause));
    return operationNotOrderedMemo.get(clause);
  };
  const operationNotOrderedUncached = (clause) => {
    const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin|commit|push)';
    const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
    if (/\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/.test(clause)) return false;
    if (/^[\s*+•>\d.)-]*(?:production|prod|staging)\s+(?:restart|redeploy|deploy(?:ment)?)\s*$/.test(clause)) return true;
    const gap = `(?:(?!\\b(?:which|that|who|where|when|if|and|but|then)\\b|${OP})[^.;,()\\-:]){0,40}?`;
    const banAfter = new RegExp(`^${gap}\\b(?:(?:is|are|remains?|van|con)\\s+)?${BAN}\\b(?!\\s+(?:to|from)\\b)`);
    const joined = new RegExp(`^\\s*(?:/|,|and|or|va|hoac)\\s*${OP}\\b`);
    const bannedAfter = (rest) => {
      if (banAfter.test(rest)) return true;
      const j = joined.exec(rest);
      return j ? bannedAfter(rest.slice(j[0].length)) : false;
    };
    const banBefore = /\b(?:forbidden|prohibited|banned)\s+(?:(?:production|prod)\s+)?$/;
    let total = 0;
    let banned = 0;
    for (const match of clause.matchAll(new RegExp(`\\b${OP}\\b`, 'g'))) {
      total += 1;
      if (bannedAfter(clause.slice(match.index + match[0].length)) || banBefore.test(clause.slice(Math.max(0, match.index - 80), match.index))) banned += 1;
    }
    return total > 0 && banned === total;
  };
  // A status/report wrap-up ("check X and Y results; then docs, commit, report") lists a bare `commit` as
  // bookkeeping next to the report it closes; it is not an ordered history operation with a remote proof.
  const statusWrapUp = /^[\s*+•>\d.)-]*(?:(?:please|hay|vui long)\s+)*(?:check|status|report|show|summari[sz]e|kiem tra|bao cao)\b/.test(actionable[0] || '')
    && actionable.some((clause) => /^[\s*+•>\d.)-]*(?:report|bao cao)\s*$/.test(clause));
  // File-path tokens name artifacts, not orders: "docs/plans/deploy.md" is not a deploy order.
  const unpathed = (clause) => clause.replace(/(?<![a-z0-9_.-])[a-z0-9_.-]*\/[a-z0-9_./-]*|(?:(?<![a-z0-9_-])|(?<=\.(?:md|txt)))[a-z0-9_-]+\.(?:md|txt)\b/g, ' ');
  const runtimeClause = (clause) => !operationNotOrdered(clause) && /(?<!\b(?:process|crash|hard|soft|graceful|after|upon|during|across|following)\s)\b(?:restart|redeploy|deploy|khoi dong lai|trien khai\s+(?:len\s+)?(?:service|server|production|prod|staging|dich vu|may chu|moi truong))\b/.test(unpathed(clause))
    && !/\.[cm]?[jt]sx?\b/.test(clause) && !/\bgit\b/.test(clause);
  const runtimeOperation = actionable.some(runtimeClause);
  // Only a PURE status wrap-up drops its bare commit; one that also orders a deploy keeps the git goal.
  const bookkeepingCommit = (clause) => statusWrapUp && !runtimeOperation && /^[\s*+•>\d.)-]*commit\s*$/.test(clause);
  const gitClause = (clause) => !operationNotOrdered(clause) && !bookkeepingCommit(clause)
    && (GIT_ORDER_LEAD.test(clause) || /\bgit\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b|\bpush\s+(?:to\s+)?origin\b/.test(clause));
  const gitOperation = actionable.some(gitClause);
  // Commit/push AND a deploy with no source-change order are TWO independent native obligations: each keeps
  // its own proof (git remote parity; deploy receipt + live check). Neither is folded into the other, and
  // owner authorization wording never drops one of them.
  const nativeDomain = cronOperation ? 'scheduled-job' : gitOperation !== runtimeOperation ? (gitOperation ? 'git-integrity' : 'service-runtime')
    : gitOperation && runtimeOperation && !sourceOrder && !codeChangeVerb && actionable.every((clause) => !PLAIN_CHANGE_VERB.test(clause) || /^[\s*+•>\d.)-]*(?:chay|run|verify|kiem tra|check)\b/.test(clause) || (clause.length > 3 && (releaseText.match(AUTH_EXCLUSION) || []).some((span) => span.includes(clause))) || HISTORY_OBJECT.test(clause)) ? 'multi' : null;
  const operation = Boolean(nativeDomain);
  if (!releasePolicy && !operation && isVerificationOnlyRequest(promptText)) return { taskKind: 'READ_ONLY', ...(bansTestRuns(promptText) ? {} : { verificationOnly: true }) };
  const CONFIG_CHANGE_REPORT_CLAUSE = /\b(?:da|has|have|had|already)\s+(?:doi|thay doi|changed?|updated?)\b|\b(?:nao|gi|which|what|report|bao cao)\b[^.;]*?\b(?:doi|thay doi|changed?|updated?)\b/;
  const CONFIG_MUTATION_VERB = /\b(?:set|change|toggle|enable|disable|switch|turn|configure|modify|update|edit|doi(?!\s+chieu\b)|bat(?!\s+dau\b)|tat(?!\s+ca\b)|chinh)\b/;
  const CONFIG_NOUN = /\b(?:configuration|config|toggle|cau hinh)\b/;
  const CONFIG_REPORT_FRAME = /^\s*(?:report|show|tell|list|describe|explain|summari[sz]e|bao cao|cho biet|liet ke|mo ta)\b/;
  const CONFIG_QUESTION_FRAME_PREFIX = /\b(?:what|which|how|report|bao cao|nao|gi)\b/;
  const config = !sourceOrder && actionable.some((clause) => {
    if (!CONFIG_NOUN.test(clause) || !CONFIG_MUTATION_VERB.test(clause)) return false;
    if (CONFIG_REPORT_FRAME.test(clause)) return false;
    const verb = CONFIG_MUTATION_VERB.exec(clause);
    if (CONFIG_QUESTION_FRAME_PREFIX.test(clause.slice(0, verb.index))) return false;
    const noun = CONFIG_NOUN.exec(clause);
    return !CONFIG_CHANGE_REPORT_CLAUSE.test(clause) || Boolean(noun && noun.index > verb.index);
  });
  const repository = Boolean(targetFile) || /[\w.-]\.(?:json|ya?ml|toml|ini)\b/.test(text);
  const mutationWord = /\b(?:implement|fix|(?<!\b(?:the|a)\s+)repair(?!\s+(?:shops?|orders?|jobs?|tickets?|status|costs?|history|requests?|kits?|services?|manuals?|guides?|reports?|logs?)\b)|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/.test(text);
  const ACTIONABLE_MUTATION_ORDER = /(?<!\b(?:what|which|how|nao|gi)\s)(?<!thay )\b(?:implement|fix(?:es)?|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/;
  const configReportQuestion = !actionable.some((clause) => ACTIONABLE_MUTATION_ORDER.test(clause))
    && actionable.some((clause) => /\b(?:configuration|config|toggle|cau hinh|tham so)\b/.test(clause)
      && CONFIG_CHANGE_REPORT_CLAUSE.test(clause));
  // "node check.js", "set `debug` to false": a name is not the word it is made of. And "set a to 2" is an order whatever else is said.
  const prose = promptText.includes('?') ? text : text.replace(/`[^`\n]*`|(?<![\w./-])[\w./-]*(?:\/[\w.-]+|\.[a-z]\w*)\b/g, ' _ ');
  const setOrder = actionable.some((clause) => SET_ORDER_LEAD.test(clause));
  const statusReport = (configReportQuestion || (!mutationWord
      && /\b(?:check|status|report|show|summari[sz]e|result|results|kiem tra|bao cao|trang thai|ket qua|da len chua)\b/.test(prose)))
    && !operation && !config && !setOrder;
  const readOnly = (/\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|debug|forensic|root cause|kiem tra|phan tich|dieu tra|doc log|tim hieu)\b/.test(prose.replace(/\bread[\s-]*only\b/g, ' ')) || statusReport
      // "Giải thích src/a.js", "Đọc src/a.js và tóm tắt", "Xem src/a.js có gì": the Vietnamese "explain/read" leading a clause,
      // with no change word anywhere ("Thêm nút xem chi tiết" stays an order).
      || (!mutationWord && !VI_READ_CHANGE_WORD.test(releaseText) && actionable.some((clause) => /^(?:(?:hay|giup|vui long|ban|em|anh)\s+)*(?:giai thich|tom tat|xem|doc)(?![\w-])/.test(clause.trim()))))
    // An additive imperative (add/create/build/them/bo sung/tao) leading its own clause is an implementation order even
    // when a sibling clause only reviews or checks, provided its object is a code/test/check artifact (a report such as
    // "create a timeline" stays read-only); descriptive mentions never lead a clause.
    && !sourceOrder && !codeChangeVerb && !setOrder && !operation && !config && !ordersChangeAcrossClauses(actionable)
    && !clauses.some((clause) => !VI_ORDER_BAN.test(clause) && VI_ORDER_IN_CLAUSE.test(clause.trim()))
    // "Read src/a.js and delete the old file" / "Review it and optimize the loop": a change verb leading its own clause is an order
    // whatever read word opens the prompt (a banned or asked clause never reaches here: actionable drops negations).
    && !actionable.some(isChangeOrderClause)
    && !actionable.some((clause) => ADDITIVE_ORDER_LEAD.test(clause));
  const taskKind = operation ? (sourceOrder || codeChangeVerb ? 'MIXED' : 'OPERATIONAL')
    : config ? 'CONFIGURATION' : documentation ? 'DOCUMENTATION_OUTPUT' : readOnly ? 'READ_ONLY' : 'CODE_IMPLEMENTATION';
  const id = text.match(/\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/)?.[0] || null;
  // Multi-operation: the goal ordered first is the primary `operationGoal`; `operationGoals` carries all of them.
  const operationGoals = nativeDomain === 'multi'
    ? (actionable.findIndex(gitClause) <= actionable.findIndex(runtimeClause) ? ['git-integrity', 'service-runtime'] : ['service-runtime', 'git-integrity'])
      .map((domain) => nativeOperationGoal(domain, actionable, text, promptText)) : null;
  return { taskKind, ...(releasePolicy ? { releasePolicy } : {}), ...(documentation ? { reportArtifact } : {}), ...(taskKind === 'READ_ONLY' && statusReport ? { statusReport: true } : {}), ...(config ? { configurationScope: repository ? 'repository' : 'external' } : {}),
    ...(operationGoals ? { operationGoal: operationGoals[0], operationGoals } : {}),
    ...(operation && !operationGoals && nativeDomain !== 'scheduled-job' ? { operationGoal: nativeOperationGoal(nativeDomain, actionable, text, promptText) } : {}),
    ...(operation && nativeDomain === 'scheduled-job' ? { operationGoal: { domain: 'scheduled-job', target: id, desiredState: /\b(?:delete|remove|cancel|xoa|huy|absent|removed|deleted|no longer|khong con)\b/.test(actionable.join(' ')) ? 'absent' : 'present',
      completionSemantics: /\b(?:ensure|dam bao)\b/.test(text)
        || actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy)\b/.test(clause)
          && /\b(?:if\s+(?:it\s+)?(?:still\s+)?exists|if\s+present|neu\s+(?:van\s+|con\s+)?ton tai)\b/.test(clause))
        ? 'ensure-state' : 'execute-and-verify',
      // "Cancel all" with nothing scheduled has no job to delete: an empty native list is then the whole proof.
      ...(id === null && EVERY_SCHEDULE.test(actionable.join(' ')) && !/\b(?:except|other than|tru|ngoai)\b/.test(text) ? { every: true } : {}) } } : {}) };
}

export function applyTaskSemantics(contract, semantic) {
  const evidence = contract?.completionEvidence || [];
  if (semantic.taskKind === 'READ_ONLY' && semantic.conditionalObligations?.length) {
    return { ...(contract || {}), ...semantic, statusReport: false, completionEvidence: ['verification-evidence'] };
  }
  if (semantic.publication) return { ...(contract || {}), ...semantic, completionEvidence: semantic.taskKind === 'MIXED'
    ? [...new Set([...evidence.filter((item) => item !== 'impact-evidence'), 'write-evidence', ...(semantic.operationGoal ? ['operation-verification'] : ['verification-evidence']), 'release-publication'])] : ['release-publication'] };
  const operationOnly = semantic.taskKind === 'OPERATIONAL'
    || (semantic.taskKind === 'CONFIGURATION' && semantic.configurationScope === 'external');
  return { ...(contract || {}), ...semantic,
    completionEvidence: semantic.taskKind === 'DOCUMENTATION_OUTPUT' ? ['report-artifact'] : operationOnly ? ['operation-verification']
      : semantic.taskKind === 'MIXED' ? [...new Set([...evidence, 'write-evidence', 'operation-verification'])]
        : semantic.taskKind === 'READ_ONLY' && semantic.stateVerification ? ['state-verification']
        : semantic.taskKind === 'READ_ONLY' && semantic.statusReport ? []
        : semantic.taskKind === 'READ_ONLY' ? (semantic.verificationOnly ? ['verification-evidence'] : ['impact-evidence'])
        // A routed contract owns the debt; an unrouted (informational/null) turn carries none, because
        // CODE_IMPLEMENTATION is the classifier's default kind, not proof that a change was ordered.
        : semantic.taskKind === 'CODE_IMPLEMENTATION' && contract ? [...new Set([...evidence, 'write-evidence', 'verification-evidence'])] : evidence };
}
