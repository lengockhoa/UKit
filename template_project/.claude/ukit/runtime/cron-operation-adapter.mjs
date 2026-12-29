// Capability adapters normalize native results; completion consumes their common receipt shape.
const ID = /^[a-f0-9-]{8,36}$/i;
function responseText(response) {
  if (typeof response === 'string') return response.trim();
  if (response?.content !== undefined && (!Array.isArray(response.content)
    || !response.content.every((c) => c?.type === 'text' && typeof c.text === 'string'))) return '';
  if (typeof response?.output === 'string') return response.output.trim();
  if (typeof response?.stdout === 'string') return response.stdout.trim();
  if (Array.isArray(response?.content) && response.content.every((c) => c?.type === 'text' && typeof c.text === 'string')) {
    return response.content.map((c) => c.text).join('\n').trim();
  }
  return '';
}
// Claude Code hands hooks `{id}` and prints `Cancelled job <id>`; anything more in the object proves nothing.
function deletedJob(response, id) {
  if (response && typeof response === 'object' && Object.keys(response).join() === 'id') return response.id === id;
  const text = responseText(response);
  return text === `Cancelled job ${id}` || text === `Cancelled ${id}`;
}
const capabilities = {
  CronDelete: { domain: 'scheduled-job', role: 'mutation', normalize(input, response) {
    const target = typeof input?.id === 'string' && ID.test(input.id) ? input.id.toLowerCase() : null;
    return { target, accepted: Boolean(target && deletedJob(response, input.id)) };
  } },
  // A job created after the last list makes that list stale: absence has to be observed again.
  CronCreate: { domain: 'scheduled-job', role: 'state', normalize() {
    return { target: null, state: 'absent', presentTargets: null, complete: false, accepted: false };
  } },
  CronList: { domain: 'scheduled-job', role: 'state', normalize(_input, response) {
    const body = response?.details && Object.hasOwn(response.details, 'jobs') ? response.details : response;
    const structured = body != null && typeof body === 'object' && Object.hasOwn(body, 'jobs');
    const jobs = Array.isArray(body?.jobs) ? body.jobs : null;
    const ids = jobs && jobs.length <= 256 && jobs.every((job) => typeof job?.id === 'string' && ID.test(job.id))
      ? jobs.map((job) => job.id.toLowerCase()) : null;
    const partial = [body, response].some((value) => value?.partial === true || value?.hasMore === true
      || Boolean(value?.nextCursor) || value?.complete === false);
    const supportedContent = response?.content === undefined || (Array.isArray(response.content)
      && response.content.every((c) => c?.type === 'text' && typeof c.text === 'string'));
    const valid = !partial && supportedContent
      && (structured ? ids !== null : /^No scheduled jobs\.?$/.test(responseText(response)));
    return { target: null, state: 'absent', presentTargets: valid ? ids || [] : null, complete: valid, accepted: valid };
  } },
};
export function cronOperationReceipt(toolName, input, response, transportSuccess, { sessionId, harness } = {}) {
  const capability = capabilities[toolName];
  if (!capability || (toolName === 'CronCreate' && transportSuccess !== true)) return null;
  const normalized = capability.normalize(input, response);
  const { accepted, ...state } = normalized;
  const scope = typeof sessionId === 'string' && sessionId.trim() ? `session:${sessionId.trim()}` : null;
  return { kind: 'operation', success: transportSuccess === true && accepted && Boolean(scope),
    transportSuccess: transportSuccess === true, harness,
    operation: { domain: capability.domain, role: capability.role, scope, ...state } };
}

// R2/R3: attributable native operations only; wrong targets, dry runs and masked exits never discharge goals.
const GIT_MUTATION = /^git\s+(?:push|commit|clean|reset|merge|rebase|stash|tag|checkout|restore|pull|cherry-pick|branch)\b/;
const GIT_VERB = /^git\s+(push|commit|clean|reset|merge|rebase|stash|tag|checkout|restore|pull|cherry-pick|branch)\b/;
const GIT_STATE = /^git\s+(?:fsck\b|diff\s+(?:--check|--exit-code|--quiet)\b|status\s+(?:--porcelain|-s|--short)\b)/;
const SERVICE_MUTATION = /^(?:docker(?:\s+compose)?|docker-compose)\s+(?:restart|up|down|stop|start|build)\b|^(?:sudo\s+)?systemctl\s+(?:restart|start|stop|reload)\b|^pm2\s+(?:restart|reload|start)\b|^kubectl\s+(?:rollout|apply)\b|^launchctl\s+kickstart\b|^(?:\.\/)?(?:scripts\/)?deploy[\w.-]*(?:\s|$)|^(?:npm|yarn|pnpm)\s+(?:run\s+)?deploy\b/;
// A native deploy script named by the owner prompt (e.g. `bash sync_server.sh`). The name is validated as a
// bare script file name and regex-escaped; only `[bash|sh] [./][dir/]<name>` followed by args counts.
const DEPLOY_SCRIPT_NAME = /^[\w.-]+\.sh$/;
function invokesDeployScript(segment, deployCommand) {
  if (typeof deployCommand !== 'string' || !DEPLOY_SCRIPT_NAME.test(deployCommand) || deployCommand.length > 64) return false;
  const escaped = deployCommand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^(?:(?:bash|sh)\\s+)?(?:\\./)?(?:[\\w.-]+/)*${escaped}(?:\\s+([\\s\\S]*))?$`).exec(segment.trim());
  if (!match) return false;
  // Informational invocations (--help/-h/--status/--version/--dry-run only) change nothing.
  const args = (match[1] || '').trim().split(/\s+/).filter(Boolean);
  return !(args.length > 0 && args.every((a) => /^(?:--help|-h|--status|--version|--dry-run)$/.test(a)));
}
// Remote authority, not stale tracking refs: gate binds sha to clean live HEAD/tracking
// remote. Native mutation success remains a separate requirement.
const GIT_LS_REMOTE = /^git\s+ls-remote\s+(\S+)\s+(refs\/heads\/\S+)\s*$/;
// Native GitHub visibility needs both fields; the gate binds the observed URL to the live remote.
const GH_REPO_VIEW = /^gh\s+repo\s+view(?:\s+(\S+))?\s+--json\s+([A-Za-z0-9_,]+)\s*$/;
const GH_VISIBILITY = /^(?:PUBLIC|PRIVATE|INTERNAL)$/;
// `git tag`, `git branch -a`, `git stash list` only read: they are not a mutation proof.
const LIST_ONLY = /^(?:-l|--list|--contains|--no-contains|--points-at|--merged|--no-merged|--show-current)(?:=|$)/;
// -v verifies a tag and -n<n> lists its message; on a branch -v only widens a listing and still creates a named one.
const TAG_LIST_ONLY = /^(?:-v|--verify|-n\d*)$/;
const VIEW_FLAG = /^(?:-[arvi]+|--all|--remotes|--verbose|--ignore-case|--no-color|--no-column|--omit-empty|(?:--color|--column|--sort|--format|--abbrev|--no-abbrev)(?:=.*)?)$/;
function isGitListing(seg) {
  const [, verb, ...args] = seg.replace(/'[^']*'|"[^"]*"/g, 'q').replace(/\d*>>?\s*&?\S+/g, '').trim().split(/\s+/);
  if (args.some((x) => x === '-h' || x === '--help')) return true;
  if (verb === 'stash') return args[0] === 'list' || args[0] === 'show';
  if (verb !== 'tag' && verb !== 'branch') return false;
  // a -m/-F message makes it a write whatever else is on the line
  if (args.some((x) => x === '-m' || x === '-F')) return false;
  // `--sort x` and `--format x`: the next word is the option's value, not a name to create
  const own = args.filter((x, i) => !/^(?:--sort|--format)$/.test(args[i - 1] ?? ''));
  return own.some((x) => LIST_ONLY.test(x) || (verb === 'tag' && TAG_LIST_ONLY.test(x))) || own.every((x) => VIEW_FLAG.test(x));
}
const DRY_RUN = /(?:^|\s)(?:--dry-run|--check|--no-act|-n)(?:\s|=|$)/;
const CURL = /^curl\s/;
// Drop one leading cd; remaining separators still mask native exit attribution.
const LEADING_CD = /^\s*cd\s+(?:"[^"\n$`\\]*"|'[^'\n]*'|[^\s;&|<>$`()]+)\s*(?:;|&&)\s*(?=\S)/;
export function stripLeadingCd(command) {
  return typeof command === 'string' ? command.replace(LEADING_CD, '') : command;
}
function requiredTargetOf(segment, required) {
  if (!required.length) return null;
  const tokens = segment.split(/\s+/);
  return required.find((name) => tokens.some((tok) => tok === name || tok.endsWith(`/${name}`))) || '(other)';
}
// Hide shell words, not separators; escaped quotes must never start a quoted span.
function maskShellArguments(command) {
  return command.replace(/'[^']*'|"(?:\\.|[^"\\])*"|\\./g, (word) => ' '.repeat(word.length));
}
// This is a bounded attribution recognizer, not a shell parser. A native shell exit
// proves a simple foreground command (or all commands in an && chain), never a
// background child, pipeline, substitution, group, or status-swallowing sequence.
export function preservesNativeOperationExit(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const text = stripLeadingCd(raw).trim();
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\' && quote !== "'") { if (++i >= text.length) return false; continue; }
    if (quote === "'") { if (c === "'") quote = null; continue; }
    // Expansions inside double quotes still execute; never hide them as arguments.
    if (c === '`' || (c === '$' && text[i + 1] === '(')) return false;
    if (quote === '"') { if (c === '"') quote = null; continue; }
    if (c === "'" || c === '"') { quote = c; continue; }
    if (';|(){}[]\n\r'.includes(c) || c === '#') return false;
    if (c === '&') {
      if (text[i + 1] === '&') { i += 1; continue; }
      if (text[i - 1] === '>' || text[i - 1] === '<' || text[i + 1] === '>') continue;
      return false;
    }
  }
  if (quote) return false;
  return !/(?:^|&&)\s*(?:!|\.(?:\s|$)|(?:if|then|else|elif|fi|for|while|until|case|function|eval|exec|source|nohup|coproc|setsid|test|command|time|trap)\b)/.test(text);
}
export function bashOperationReceipt(rawCommand, response, transportSuccess, goal, { sessionId, harness } = {}) {
  const command = stripLeadingCd(rawCommand);
  const domain = goal?.domain;
  const scope = typeof sessionId === 'string' && sessionId.trim() ? `session:${sessionId.trim()}` : null;
  if (!['git-integrity', 'service-runtime'].includes(domain) || typeof command !== 'string') return null;
  const required = Array.isArray(goal.requiredTargets) ? goal.requiredTargets : [];
  // Preserve offsets while hiding quoted arguments: only unquoted && separates commands.
  const bare = maskShellArguments(command);
  // Pipelines have no per-command exit proof here; the word "pipefail" is not shell state.
  const masked = !preservesNativeOperationExit(rawCommand);
  const real = [];
  let start = 0;
  for (const separator of bare.matchAll(/&&/g)) {
    real.push(command.slice(start, separator.index).trim());
    start = separator.index + 2;
  }
  real.push(command.slice(start).trim());
  // `git -C <dir> / -c k=v / --no-pager <verb>` is the same git operation as `git <verb>`.
  for (let i = 0; i < real.length; i += 1) {
    real[i] = real[i].replace(/^git(?:\s+(?:-C\s+\S+|-c\s+\S+|--no-pager|--git-dir=\S+|--work-tree=\S+))+(?=\s)/, 'git');
  }
  const text = responseText(response);
  const hasOutputField = typeof response === 'string' || typeof response?.stdout === 'string' || typeof response?.output === 'string';
  let role = null; let proven = false; let target = null; let remoteSync = null; let github = null; let ghObserved = false;
  for (const seg of real) {
    // `git diff --check` is a real verification, not a dry-run mutation.
    // `git commit -n` is --no-verify (a real commit), unlike push/clean/etc. where -n is a dry run.
    const dryProbe = seg.replace(/'[^']*'|"[^"]*"/g, '""');
    let dryText = /^git\s+commit\b/.test(seg) ? dryProbe.replace(/(?:^|\s)-n(?=\s|$)/g, ' ') : dryProbe;
    // Clustered short flags (`git push -fn`, `git add -nA`) are still a dry run.
    if (/^git\s+(?:push|clean|add|rm|mv)\b/.test(seg)) dryText = dryText.replace(/(?:^|\s)-[A-Za-z]*n[A-Za-z]*(?=\s|$)/g, ' -n ');
    if (!seg || /^cd\s+\S+$/.test(seg) || (DRY_RUN.test(dryText)
      && !(domain === 'git-integrity' && /^git\s+diff\s+--check(?:\s|$)/.test(seg)))) continue;
    if (domain === 'git-integrity') {
      const lsRemote = seg.match(GIT_LS_REMOTE);
      if (lsRemote) {
        const lines = text.split('\n').map((l) => l.trimEnd()).filter(Boolean);
        const hit = hasOutputField && lines.length === 1 ? lines[0].match(/^([0-9a-f]{40}|[0-9a-f]{64})\t(refs\/heads\/\S+)$/) : null;
        role = 'state';
        if (hit && hit[2] === lsRemote[2] && lsRemote[1].length <= 256 && lsRemote[2].length <= 256) {
          remoteSync = { remote: lsRemote[1], ref: hit[2], sha: hit[1] };
          proven = true;
        }
      } else if (seg.match(GH_REPO_VIEW)) {
        const ghView = seg.match(GH_REPO_VIEW);
        role = 'state';
        ghObserved = true;
        const fields = ghView[2].split(',').map((f) => f.trim());
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { parsed = null; }
        if (hasOutputField && text.length > 0 && text.length <= 4096 && fields.includes('url') && fields.includes('visibility')
          && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          && typeof parsed.url === 'string' && parsed.url.length > 0 && parsed.url.length <= 256
          && typeof parsed.visibility === 'string' && GH_VISIBILITY.test(parsed.visibility)) {
          github = { ...(ghView[1] ? { repo: ghView[1] } : {}), url: parsed.url, visibility: parsed.visibility };
          proven = true;
        }
      } else if (GIT_STATE.test(seg)) {
        const wanted = goal.check;
        const kind = /\bfsck\b/.test(seg) ? 'fsck' : /\bdiff\b/.test(seg) ? 'diff-check' : 'status';
        // `-- <pathspec>` / extra paths narrow the check; only a whole-tree status proves a clean tree.
        const wholeTree = kind !== 'status' || !/\s--\s|\s--porcelain=\S*\s+\S|(?:--porcelain|-s|--short)\s+[^\s-]/.test(seg);
        if (!wholeTree || (wanted && kind !== wanted)) continue;
        role = 'state';
        const historyOnly = required.length > 0 && required.every((verb) => ['commit', 'push', 'tag'].includes(verb));
        const untrackedOnly = /^git\s+status\s+--porcelain\s*$/.test(seg)
          && text.split('\n').every((line) => !line || line.startsWith('?? '));
        proven = kind === 'status' ? hasOutputField && (text === '' || (historyOnly && untrackedOnly)) : true;
      } else if (GIT_VERB.test(seg) && role !== 'state' && !isGitListing(seg)) {
        role = 'mutation';
        target = seg.match(GIT_VERB)[1];
      }
    } else if ((SERVICE_MUTATION.test(seg) || invokesDeployScript(seg, goal.deployCommand)) && role !== 'state') {
      role = 'mutation';
      target = requiredTargetOf(seg, required);
    } else if (CURL.test(seg)) {
      const url = seg.match(/https?:\/\/\S+/)?.[0];
      if (!url) continue;
      let pathname = null;
      try { pathname = new URL(url.replace(/["']/g, '')).pathname; } catch { continue; }
      const probe = goal.probe || {};
      if (probe.path && pathname.replace(/\/$/, '') !== probe.path.replace(/\/$/, '')) continue;
      const code = /%\{http_code\}/.test(seg) ? text.match(/(\d{3})\s*$/)?.[1] || null : null;
      const failFlag = /(?:^|\s)(?:-[a-zA-Z]*f[a-zA-Z]*|--fail(?:-with-body)?)(?:\s|$)/.test(seg);
      role = 'state';
      if (code) proven = probe.status ? code === probe.status : /^2/.test(code);
      else proven = failFlag && (!probe.status || probe.status.startsWith('2'));
    }
  }
  if (!role) return null;
  // Mixed/masked stdout cannot prove or refute state; standalone dirty status still fails.
  if (domain === 'git-integrity' && role === 'state'
    && (masked || real.filter((seg) => seg && !/^cd\s+\S+$/.test(seg)).length !== 1)) return null;
  // Failed GitHub views invalidate prior visibility; other failed Git transports mint no state proof.
  if (domain === 'git-integrity' && role === 'state' && transportSuccess !== true && !ghObserved) return null;
  const ok = transportSuccess === true && !masked && Boolean(scope) && (role === 'mutation' || proven);
  return { kind: 'operation', success: ok, transportSuccess: transportSuccess === true, harness,
    ...(masked ? { exitStatusUnproven: true } : {}),
    operation: { domain, role, scope, target: role === 'state' ? null : target,
      ...(role === 'state' ? { state: 'verified', complete: ok,
        ...(remoteSync && ok ? { remoteSync } : {}), ...(github && ok ? { github } : {}) } : {}) } };
}

// Release evidence: `npm publish` and `npm view <pkg> version` as REAL Bash tool results. The command must
// be the checked command (no pipe/`;`/`||` masking), a dry run is not a publish, and a view only counts when
// the registry actually printed a semver. Agent prose is never evidence; the completion gate compares the
// recorded version with package.json and live Git state before it treats a release as published.
const NPM_PUBLISH = /^npm\s+publish(?:\s|$)/;
const NPM_VIEW = /^npm\s+view\s+(\S+?)(?:@(\S+))?\s+(version|dist\.shasum)(?:\s+--prefer-online)?(?:\s+2>&1)?\s*$/;
const SEMVER_LINE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
export function releaseReceipt(rawCommand, response, transportSuccess) {
  if (typeof rawCommand !== 'string') return null;
  const command = stripLeadingCd(rawCommand);
  const masked = !preservesNativeOperationExit(rawCommand);
  const segments = command.split('&&').map((seg) => seg.trim()).filter((seg) => seg && !/^cd\s+\S+$/.test(seg));
  if (segments.length !== 1) return null;
  const [seg] = segments;
  const ok = transportSuccess === true && !masked;
  if (NPM_PUBLISH.test(seg)) {
    if (DRY_RUN.test(seg.replace(/'[^']*'|"[^"]*"/g, '""'))) return null;
    const published = responseText(response).match(/(?:^|\n)\+\s+((?:@[^\s/]+\/)?[^\s@]+)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\s*(?:\n|$)/);
    return { type: 'publish', success: ok, ...(published ? { package: published[1], version: published[2] } : {}) };
  }
  const view = seg.match(NPM_VIEW);
  if (view) {
    const text = responseText(response);
    if (view[3] !== 'version') {
      const sha = /^[a-f0-9]{40}$/.test(text) && SEMVER_LINE.test(view[2] || '') && text;
      return { type: 'view', success: ok && !!sha, version: view[2], integrity: sha, package: view[1] };
    }
    const version = SEMVER_LINE.test(text) ? text : null;
    return { type: 'view', success: ok && version !== null, version, package: view[1] };
  }
  return null;
}

export function releaseOperationReceipt(command, response, transportSuccess, { sessionId, harness, candidate } = {}) {
  const found = releaseReceipt(command, response, transportSuccess);
  if (!found) return null;
  const scope = typeof sessionId === 'string' && sessionId.trim() ? `session:${sessionId.trim()}` : null;
  const ok = found.success === true && Boolean(scope);
  const base = { kind: 'operation', success: ok, transportSuccess: transportSuccess === true, harness };
  if (found.type === 'publish') {
    const state = found.package && found.version ? `published:${found.package}@${found.version}` : 'unproven';
    const shasum = responseText(response).match(/(?:^|\n)npm notice shasum:\s+([a-f0-9]{40})\s*(?:\n|$)/)?.[1];
    return { ...base, operation: { domain: 'release', role: 'mutation', scope, target: 'npm-publish', state,
      ...(/^[a-f0-9]{40,64}$/.test(candidate || '') ? { candidate } : {}), ...(shasum ? { integrity: shasum } : {}) } };
  }
  const state = ok && `published:${found.package}@${found.version}`.length <= 200
    ? `published:${found.package}@${found.version}` : 'unproven';
  return { ...base, operation: { domain: 'release', role: 'state', scope, target: null, state, complete: ok && state !== 'unproven',
    ...(found.integrity ? { integrity: found.integrity, integrityFor: `${found.package}@${found.version}` } : {}) } };
}
