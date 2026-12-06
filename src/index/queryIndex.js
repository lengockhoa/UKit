// Thin adapter over the single index implementation in the installed runtime.
export {
  queryCodeIndex,
  getFileOutline,
  resolveSymbolCandidates,
  querySymbolCandidates,
  FALLBACK_SEARCH_IGNORE_DIRS,
  boundedSourceSearch,
  queryAnalog,
  clearIndexArtifactCache,
  queryMatchedSymbolNames,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
