// Pure (I/O-free) sensitive-path predicate shared by the context pack builder
// (src/index/contextPack.js) and the delegation candidate mapper
// (src/core/agentRuntime/context.js). One definition so the two cannot drift.
export function isSensitivePath(value) {
  const normalized = String(value ?? '').replace(/\\/g, '/');
  const segments = normalized.split('/');
  const base = segments[segments.length - 1] ?? '';
  if (base.toLowerCase().startsWith('.env')) {
    return true;
  }
  if (/\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(base)) {
    return true;
  }
  if (/^(?:credentials?|\.git-credentials|\.npmrc|\.netrc|\.pypirc)(?:\.[^/]*)?$/i.test(base)) {
    return true;
  }
  if (/^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.[^/]*)?$/i.test(base)) {
    return true;
  }
  return segments.includes('.ssh') || segments.includes('.aws') || segments.includes('.gnupg');
}
