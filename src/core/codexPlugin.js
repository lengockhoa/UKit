import { spawnSync as defaultSpawnSync } from 'node:child_process';

// Auto-install of the official OpenAI Codex plugin for Claude Code (plugin only: Codex CLI
// presence / reviewer readiness is checked separately at /ukit:sol-review time). Advisory:
// installCodexPlugin never throws. Never touches /codex:setup, review gate, Codex auth, ~/.codex.

const PLUGIN_NAME = 'codex';
const MARKETPLACE_NAME = 'openai-codex';
const MARKETPLACE_REPO = 'openai/codex-plugin-cc';
export const CODEX_PLUGIN_ID = `${PLUGIN_NAME}@${MARKETPLACE_NAME}`;

// Same model as npmCommand.js: strict allowlist, no shell string from free-form input.
const SAFE_CLAUDE_ARG = /^[A-Za-z0-9@._/:=+~^-]+$/;

export function claudeInvocation(args, { platform = process.platform, env = process.env } = {}) {
  for (const arg of args) {
    if (typeof arg !== 'string' || !SAFE_CLAUDE_ARG.test(arg)) {
      throw new Error(`Refusing unsafe claude argument: ${JSON.stringify(arg)}`);
    }
  }
  if (platform !== 'win32') return { command: 'claude', args: [...args], options: {} };
  return {
    command: env.ComSpec || env.COMSPEC || 'cmd.exe',
    args: ['/d', '/s', '/c', ['claude', ...args].join(' ').replace(/\^/g, '^^')],
    options: { windowsVerbatimArguments: true, windowsHide: true },
  };
}

function redact(text) {
  return String(text)
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk|ghp|gho|xox[a-z])-?[A-Za-z0-9_-]{8,}/g, '[redacted]');
}

function firstLine(text) {
  const line = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '';
  return redact(line).slice(0, 160);
}

function failureReason(step, res) {
  const timedOut = res?.error?.code === 'ETIMEDOUT' || res?.signal === 'SIGTERM' && res?.status == null;
  const code = timedOut ? 'timeout' : (res?.error ? String(res.error.code ?? res.error.message) : `exit ${res?.status}`);
  const detail = firstLine(res?.stderr) || firstLine(res?.stdout);
  const text = `${step}: ${code}${detail ? ` ${detail}` : ''}`;
  const policy = /managed|policy|blocked/i.test(`${res?.stderr ?? ''} ${res?.stdout ?? ''}`);
  return (policy ? `policy: ${text}` : text).slice(0, 220);
}

export async function installCodexPlugin({
  projectRoot,
  dryRun = false,
  enabled = true,
  spawn = defaultSpawnSync,
  timeoutMs = 120000,
  env = process.env,
  platform = process.platform,
} = {}) {
  const steps = [];
  const result = (status, reason, extra = {}) => ({
    status, reason, steps, reloadHint: false, pluginId: CODEX_PLUGIN_ID, scope: extra.scope ?? null, ...extra,
  });
  try {
    if (enabled === false || String(env?.UKIT_CODEX_PLUGIN ?? '').toLowerCase() === 'off') {
      return result('skipped', 'disabled-by-config');
    }
    if (dryRun) return result('dry-run', 'dry-run');

    const run = (name, args) => {
      const inv = claudeInvocation(args, { platform, env });
      let res;
      try {
        res = spawn(inv.command, inv.args, {
          ...inv.options, cwd: projectRoot, env, encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'],
        }) ?? {};
      } catch (error) {
        res = { error, status: null };
      }
      const ok = !res.error && res.status === 0;
      steps.push({ name, ok });
      return { ...res, ok };
    };
    const parseList = (name, res) => {
      const parsed = JSON.parse(String(res.stdout ?? ''));
      if (!Array.isArray(parsed)) throw new Error(`${name}: not an array`);
      return parsed;
    };
    const listPlugins = (name) => {
      const res = run(name, ['plugin', 'list', '--json']);
      if (!res.ok) return { fail: failureReason(name, res) };
      try { return { list: parseList(name, res) }; } catch { return { fail: `${name}: invalid-json` }; }
    };

    const version = run('version', ['--version']);
    if (!version.ok) return result('skipped', 'claude-cli-not-found');

    const before = listPlugins('plugin-list');
    if (before.fail) return result('failed', before.fail);
    const existing = before.list.find((p) => p?.id === CODEX_PLUGIN_ID);
    if (existing) {
      return existing.enabled === false
        ? result('disabled-by-user', 'plugin-disabled-by-user', { scope: existing.scope ?? null })
        : result('already-installed', 'present', { scope: existing.scope ?? null });
    }

    let marketplaces;
    const mlist = run('marketplace-list', ['plugin', 'marketplace', 'list', '--json']);
    if (!mlist.ok) return result('failed', failureReason('marketplace-list', mlist));
    try { marketplaces = parseList('marketplace-list', mlist); } catch { return result('failed', 'marketplace-list: invalid-json'); }
    const marketplaceExisted = marketplaces.some((m) => m?.name === MARKETPLACE_NAME);
    if (!marketplaceExisted) {
      const add = run('marketplace-add', ['plugin', 'marketplace', 'add', MARKETPLACE_REPO, '--json']);
      if (!add.ok) return result('failed', failureReason('marketplace-add', add));
    }

    const install = run('plugin-install', ['plugin', 'install', CODEX_PLUGIN_ID, '--scope', 'local', '--json']);
    if (!install.ok) return result('failed', failureReason('plugin-install', install));

    const after = listPlugins('verify');
    if (after.fail) return result('failed', after.fail);
    const entry = after.list.find((p) => p?.id === CODEX_PLUGIN_ID);
    if (!entry || entry.enabled === false) return result('failed', 'not-listed-after-install');
    return result(marketplaceExisted ? 'repaired' : 'installed', 'ok', { scope: entry.scope ?? 'local', reloadHint: true });
  } catch (error) {
    return result('failed', `unexpected: ${firstLine(error?.message)}`);
  }
}

export function formatCodexPluginReport(result) {
  const r = result ?? {};
  const id = r.pluginId ?? CODEX_PLUGIN_ID;
  const scope = r.scope ? `, ${r.scope} scope` : '';
  let line;
  switch (r.status) {
    case 'installed':
    case 'repaired':
      line = `Codex plugin: ${r.status} (${id}${scope})${r.reloadHint ? ' — run /reload-plugins in an open Claude Code session' : ''}`;
      break;
    case 'already-installed': line = `Codex plugin: already installed (${id}${scope})`; break;
    case 'disabled-by-user': line = `Codex plugin: left disabled (${id}${scope}) — disabled by you, not re-enabled`; break;
    case 'dry-run': line = 'Codex plugin: dry-run (no changes)'; break;
    case 'skipped':
      line = `Codex plugin: skipped (${r.reason === 'claude-cli-not-found' ? 'claude CLI not found' : r.reason === 'disabled-by-config' ? 'disabled by config / UKIT_CODEX_PLUGIN=off' : r.reason})`;
      break;
    case 'failed': line = `Codex plugin: failed (${r.reason}) — UKit install continued`; break;
    default: line = `Codex plugin: ${r.status ?? 'unknown'}`;
  }
  return [line, 'Codex plugin step covers the plugin only; Codex CLI / reviewer readiness is checked at /ukit:sol-review time.'];
}
