// The single boundary between Code Mode and the ukit-native loader (index/lib/native.mjs). Every other codemode module reaches the
// binary only through here, so the loader has exactly one importer in this directory and the binary name stays defined in one place.
export { NATIVE_BINARY_NAME } from '../index/lib/native.mjs';

let loaded = null;
/** The loader module, imported on first use (resolveNativeBackend, openNativeSession, nativeGrepFiles, ...). */
export const loadNative = () => (loaded ??= import('../index/lib/native.mjs'));

const CHILD_ENV_KEYS = ['PATH', 'Path', 'HOME', 'TMPDIR', 'LANG', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE'];
/** The only environment the engine child gets: a program must never be able to reach API keys or tokens through the child's inherited env. */
export function minimalChildEnv(env = process.env) {
  const out = {};
  for (const k of CHILD_ENV_KEYS) if (typeof env[k] === 'string' && env[k] !== '') out[k] = env[k];
  return out;
}
