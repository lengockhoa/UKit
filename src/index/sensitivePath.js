// Pure (I/O-free) predicate that decides whether a file path is sensitive (.env*, key/cert files, credential files,
// id_rsa-style SSH keys, .ssh/.aws/.gnupg dirs). Single definition used by the delegation candidate mapper
// (src/core/agentRuntime/context.js).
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
