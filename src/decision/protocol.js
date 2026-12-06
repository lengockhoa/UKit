// v4: re-export surface only. The single hand-written source is
//   template_project/.claude/ukit/index/unic-decision.mjs
// (standalone, shipped into user projects). Do not add logic here.
export {
  encodeQuestion,
  DECISION_CONTRACT_VERSION,
  observedModelOf,
  COMBINED_TOOL,
  encodeBatch,
  classifyLanguage,
  parseBatchResponse,
} from '../../template_project/.claude/ukit/index/unic-decision.mjs';
