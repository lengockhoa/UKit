// M7 staged release for the embedded-prebuilds single package (see docs/release/v4-native-prebuilds.md
// "Distribution decision"): publish to `next` -> isolated verification FROM `next` -> promote to `latest`
// via dist-tag -> post-promotion verification. Every mutation is written to a ledger as an intent BEFORE
// it runs and a receipt AFTER; a resumed run reconciles an unreceipted intent against the registry and
// never republishes a version that already exists. `latest` only moves after `next` verified.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const STAGES = ['publish-next', 'verify-next', 'promote-latest', 'verify-latest'];

function load(ledgerPath, pkg, version) {
  if (existsSync(ledgerPath)) {
    const l = JSON.parse(readFileSync(ledgerPath, 'utf8'));
    if (l.pkg !== pkg || l.version !== version) throw new Error(`ledger ${ledgerPath} belongs to ${l.pkg}@${l.version}, not ${pkg}@${version}`);
    return l;
  }
  return { schema: 'ukit-staged-release/1', pkg, version, steps: {} };
}

function save(ledgerPath, ledger) {
  mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const tmp = `${ledgerPath}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(ledger, null, 2)}\n`);
  renameSync(tmp, ledgerPath);
}

// npm(args) -> { status, stdout }. A failed registry read (E404) means "absent", not an error.
function readVersion(npm, spec) {
  const r = npm(['view', spec, 'version']);
  return r.status === 0 ? String(r.stdout).trim() : null;
}
function readIntegrity(npm, spec) {
  const r = npm(['view', spec, 'dist.integrity']);
  return r.status === 0 ? String(r.stdout).trim() || null : null;
}
// Why npm failed, in its own words (a refused gate, a missing login, a rejected write), so the report names the blocker.
function npmReason(r) {
  const lines = String(r.stderr ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !/complete log of this run|^npm (warn|notice)/i.test(l));
  const why = lines.filter((l) => /REFUSED|^npm error/i.test(l)).slice(0, 4).join(' | ').replace(/(_authToken\s*=\s*|Bearer\s+)\S+/gi, '$1[redacted]').slice(0, 400);
  return `exit ${r.status}${why ? `: ${why}` : ''}`;
}
function readTags(npm, pkg) {
  const r = npm(['view', pkg, 'dist-tags', '--json']);
  if (r.status !== 0) return {};
  try { return JSON.parse(r.stdout); } catch { return {}; }
}

// Distinguishes what a ledger actually proves: nothing / packaged (intent only) / published-next (on the
// registry, not yet verified) / verified-next / promoted (latest tag moved, not yet verified) / usable (verified
// from latest). Never reports a state a receipt does not back.
export function describeRelease(ledger) {
  const st = ledger?.steps ?? {};
  const r = (s) => Boolean(st[s]?.receipt);
  let state = 'not-started';
  if (st['publish-next']?.intent) state = 'packaged';
  if (r('publish-next')) state = 'published-next';
  if (r('verify-next')) state = 'verified-next';
  if (r('promote-latest')) state = 'promoted';
  if (r('verify-latest')) state = 'usable';
  const failed = Object.entries(st).find(([, v]) => v?.failed);
  return {
    pkg: ledger?.pkg ?? null,
    version: ledger?.version ?? null,
    state,
    channel: state === 'promoted' || state === 'usable' ? 'latest' : (r('publish-next') ? 'next' : null),
    integrity: st['publish-next']?.integrity ?? null,
    adopted: Boolean(st['publish-next']?.adopted),
    controller: st['publish-next']?.controller ?? null,
    failed: failed ? { stage: failed[0], reason: failed[1].failed } : null,
  };
}

const STATE_VI = {
  'not-started': 'chưa bắt đầu',
  packaged: 'đã đóng gói, chưa phát hành',
  'published-next': 'đã phát hành lên kênh next, chưa xác minh',
  'verified-next': 'đã xác minh từ kênh next, chưa nâng lên latest',
  promoted: 'đã nâng lên latest, chưa xác minh sau khi nâng',
  usable: 'đã phát hành và xác minh dùng được từ latest',
};

// Vietnamese delivery report: package, version, channel, integrity, consumer result and the failing stage.
// consumerVerified is true only when a receipt backs the isolated-install verification of that channel.
/** Update path claim + evidence: verified only when a passing upgrade-evidence file names this predecessor and candidate. */
// `fingerprint` (the current candidate) binds the evidence to this exact build: evidence naming another build of the same
// version, or no build at all, is not proof for this candidate.
export function resolveUpdatePath({ from = null, evidence = null, version, fingerprint = null }) {
  // No fingerprint (no git checkout) fails closed: a version match alone is never proof.
  const sameBuild = Boolean(fingerprint) && evidence?.candidateFingerprint === fingerprint;
  const proven = evidence && evidence.ok === true && evidence.candidate === version && sameBuild && typeof evidence.predecessor === 'string' && evidence.predecessor;
  if (proven && (!from || from === evidence.predecessor)) return { from: evidence.predecessor, verified: true };
  return from ? { from, verified: false } : null;
}

/**
 * Native prebuild target claims (UVE-P2 L515): a target is "verified" only when an evidence record names it as its
 * `platform` (a manifest `verified: true` flag alone is never proof, and a `notCovered` note is never proof). Every
 * other target is reported by name as unverified, with the recorded reason when an evidence record says why
 * (e.g. no runner for it) - never silently implied to be covered.
 */
export function resolveNativeTargetClaims({ manifest = null, evidenceDocs = [] } = {}) {
  const docs = (Array.isArray(evidenceDocs) ? evidenceDocs : []).filter((d) => d && typeof d === 'object');
  // A record counts as proof only with a PASSING outcome: verdict PASS, or a non-empty results list with zero
  // false negatives. An empty ledger, a FAIL verdict or any recorded miss never verifies the target it names.
  const passing = (d) => {
    if (typeof d.verdict === 'string') return d.verdict.toUpperCase() === 'PASS';
    if (d.ok === false || (Number(d.falseNegatives) || 0) > 0) return false;
    return Array.isArray(d.results) && d.results.length > 0 && d.falseNegatives === 0;
  };
  const named = new Set(docs.filter(passing).map((d) => d.platform).filter((v) => typeof v === 'string'));
  const namedNotPassing = new Set(docs.filter((d) => !passing(d)).map((d) => d.platform).filter((v) => typeof v === 'string'));
  const verified = [];
  const unverified = [];
  for (const key of Object.keys(manifest?.targets ?? {})) {
    if (named.has(key)) { verified.push(key); continue; }
    const note = docs.map((d) => d.notCovered).find((n) => typeof n === 'string' && n.includes(key));
    const flagged = manifest.targets[key]?.verified === true;
    const reason = note ? `không có bằng chứng: ${note}`
      : namedNotPassing.has(key) ? 'bản ghi bằng chứng nêu nền tảng này nhưng kết quả không đạt (rỗng, FAIL hoặc có sót)'
        : 'không có bản ghi bằng chứng nêu nền tảng này';
    unverified.push({ key, reason, ...(flagged ? { claimRejected: true } : {}) });
  }
  return { verified, unverified };
}

export function formatReleaseReportVi(summary, { candidate = null, updatePath = null, limits = null, nativeTargets = null } = {}) {
  const s = summary ?? describeRelease(null);
  const consumer = s.state === 'usable' ? 'đạt (cài sạch từ latest)' : (s.state === 'verified-next' || s.state === 'promoted' ? 'đạt từ kênh next' : 'chưa xác minh');
  const lines = [
    `Gói: ${s.pkg ?? 'không rõ'}`,
    `Phiên bản: ${s.version ?? 'không rõ'}`,
    `Trạng thái: ${STATE_VI[s.state] ?? s.state}`,
    `Kênh: ${s.channel ?? 'chưa có'}`,
    `Integrity: ${s.integrity ?? 'không rõ'}`,
    `Kết quả người dùng cài sạch: ${consumer}`,
  ];
  if (candidate) lines.push(`Ứng viên: ${candidate}`);
  // Update path: the predecessor version the candidate was reached from through the ordinary `ukit update` entry.
  // Shown as verified only with upgrade evidence (updatePath.verified); a bare --from claim is labelled unverified.
  if (updatePath?.from) lines.push(`Đường cập nhật: ${updatePath.from} -> ${s.version ?? 'không rõ'} qua ukit update${updatePath.verified ? '' : ' (chưa kiểm chứng trong lần chạy này)'}`);
  // Verification limits (host/platform/fixture) are stated, never implied to be universal.
  if (limits) lines.push(`Giới hạn kiểm chứng: ${limits}`);
  // Native targets without evidence are named, never reported as verified (infrastructure unavailable != verified).
  if (nativeTargets?.verified?.length) lines.push(`Nền tảng native đã kiểm chứng: ${nativeTargets.verified.join(', ')}`);
  for (const t of nativeTargets?.unverified ?? []) lines.push(`Nền tảng native CHƯA kiểm chứng: ${t.key} (${t.reason})`);
  if (s.controller) lines.push(`Lượt phát hành khởi tạo: ${s.controller}`);
  if (s.adopted) lines.push('Lưu ý: bản đã có sẵn trên registry và được nhận lại, không phát hành lần hai.');
  if (s.failed) lines.push(`Dừng tại ${s.failed.stage}: ${s.failed.reason}`);
  // Next safe resume trigger: the ledger keeps every receipted step, so re-running the same command continues here.
  if (s.state !== 'usable') lines.push(`Điều kiện còn lại / bước tiếp: ${s.failed ? `khắc phục lỗi tại ${s.failed.stage}` : 'hoàn tất các bước chưa có biên nhận'}, rồi chạy lại cùng lệnh; các bước đã có biên nhận không chạy lại.`);
  return lines.join('\n');
}

// `yarn <script>` (yarn v1) exports npm_config_registry=https://registry.yarnpkg.com to the child, so a staged release
// started as `yarn release:staged` would publish to / read tags from yarn's mirror (ENEEDAUTH, stale dist-tags).
// Drop only that injected mirror value; an explicitly configured other registry is kept as is.
export function npmRegistryEnv(env = process.env) {
  const out = { ...env };
  for (const k of Object.keys(out)) {
    if (!/^npm_config_registry$/i.test(k)) continue;
    let host = '';
    try { host = new URL(String(out[k])).hostname.toLowerCase(); } catch { /* not a URL: leave it to npm */ }
    if (host === 'registry.yarnpkg.com') delete out[k];
  }
  return out;
}

export function runStagedRelease({ pkg, version, npm, ledgerPath, verify, integrity = null, controller = null, log = () => {}, now = () => new Date().toISOString() }) {
  const ledger = load(ledgerPath, pkg, version);
  const persist = () => save(ledgerPath, ledger);
  // A `failed` mark describes the attempt that stopped; this re-run starts a new attempt, so earlier stops move to
  // `priorFailure` (kept for the record) and only a stop in this run is reported as the current stopping point.
  for (const st of Object.values(ledger.steps ?? {})) if (st?.failed) { st.priorFailure = st.failed; delete st.failed; }
  const done = (s) => ledger.steps[s]?.receipt;
  // Each operation names the controller (the release run) that started it. A later run that starts the operation again
  // keeps the earlier attempt; a later run that only finds the operation already landed is recorded as `receiptedBy`
  // and never replaces the original controller. A ledger written before controllers were recorded stays `null`.
  const intent = (s, extra = {}) => {
    const { attempts = [], ...prev } = ledger.steps[s] ?? {};
    const kept = prev.intent ? [...attempts, prev] : attempts;
    ledger.steps[s] = { intent: now(), controller, ...extra, ...(kept.length ? { attempts: kept } : {}) }; persist();
  };
  const receipt = (s, extra = {}) => {
    const by = ledger.steps[s]?.controller ?? null;
    ledger.steps[s] = { ...ledger.steps[s], receipt: now(), ...(controller !== by ? { receiptedBy: controller } : {}), ...extra }; persist();
  };
  const stop = (s, reason) => { ledger.steps[s] = { ...ledger.steps[s], failed: reason }; persist(); return { ok: false, stage: s, reason, ledger, summary: describeRelease(ledger) }; };
  const onRegistry = () => readVersion(npm, `${pkg}@${version}`) === version;

  // 1. publish to next. Non-atomic safe: a version already on the registry is adopted, never republished.
  if (!done('publish-next')) {
    const hadIntent = Boolean(ledger.steps['publish-next']?.intent);
    if (onRegistry()) {
      const registryIntegrity = readIntegrity(npm, `${pkg}@${version}`);
      if (!hadIntent && integrity && registryIntegrity && registryIntegrity !== integrity) {
        return stop('publish-next', `conflict: ${pkg}@${version} already exists with different integrity (registry ${registryIntegrity}, local ${integrity}); refusing to publish over it`);
      }
      if (!hadIntent) return stop('publish-next', `${pkg}@${version} already exists without a ledger intent; refusing to publish over it`);
      log(`publish-next: ${pkg}@${version} already on registry (unreceipted intent) - adopting, not republishing`);
      receipt('publish-next', { adopted: true });
    } else {
      intent('publish-next', { channel: 'next', integrity });
      const r = npm(['publish', '--tag', 'next']);
      if (r.status !== 0) {
        // A failed/crashed publish may still have landed: re-read before declaring failure.
        if (!onRegistry()) return stop('publish-next', `npm publish failed (${npmReason(r)})`);
        receipt('publish-next', { adopted: true });
      } else receipt('publish-next');
    }
  }
  const tags = readTags(npm, pkg);
  if (tags.next !== version) return stop('publish-next', `dist-tag next is ${tags.next ?? 'unset'}, expected ${version}`);

  // 2. isolated install/update verification from next
  if (!done('verify-next')) {
    intent('verify-next');
    const r = verify('next');
    if (!r.ok) return stop('verify-next', r.reason || 'verification from next failed');
    receipt('verify-next');
  }

  // 3. promote: dist-tag add is idempotent; skipped when latest already equals version
  if (!done('promote-latest')) {
    intent('promote-latest');
    if (readTags(npm, pkg).latest !== version) {
      const r = npm(['dist-tag', 'add', `${pkg}@${version}`, 'latest']);
      if (r.status !== 0 && readTags(npm, pkg).latest !== version) return stop('promote-latest', `npm dist-tag add failed (${npmReason(r)})`);
    }
    receipt('promote-latest');
  }

  // 4. post-promotion verification
  if (!done('verify-latest')) {
    intent('verify-latest');
    if (readTags(npm, pkg).latest !== version) return stop('verify-latest', `dist-tag latest is not ${version}`);
    const r = verify('latest');
    if (!r.ok) return stop('verify-latest', r.reason || 'verification from latest failed');
    receipt('verify-latest');
  }
  return { ok: true, ledger, summary: describeRelease(ledger) };
}
