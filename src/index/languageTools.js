// Re-export only: the one implementation is the runtime file delivered to projects. Add no logic here.
export {
  buildRouteSignalText,
  buildSearchDescriptor,
  normalizeIdentifierTokens,
  expandIdentifierQueryVariants,
  isOrderedTokenSubsequence,
  isCompactCharSubsequence,
  boundedDamerauDistance,
  FUZZY_EDIT_DISTANCE_MIN_LENGTH,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
