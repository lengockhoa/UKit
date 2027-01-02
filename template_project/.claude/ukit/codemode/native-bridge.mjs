// The single boundary between Code Mode and the ukit-native loader (index/lib/native.mjs). Every other codemode module reaches the
// binary only through here, so the loader has exactly one importer in this directory and the binary name stays defined in one place.
export { NATIVE_BINARY_NAME } from '../index/lib/native.mjs';

let loaded = null;
/** The loader module, imported on first use (resolveNativeBackend, openNativeSession, nativeGrepFiles, ...). */
export const loadNative = () => (loaded ??= import('../index/lib/native.mjs'));
