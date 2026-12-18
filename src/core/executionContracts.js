export { classifyTaskSemantics, applyTaskSemantics, isVerificationOnlyRequest } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
//
// Execution-contract table: re-export surface only.
// The single hand-written source is
//   template_project/.claude/ukit/index/execution-contracts.mjs
// (standalone, node built-ins only, shipped into user projects). Do not
// add literal tables here; tests/consistency/executionContractSingleSource.test.js
// fails if a literal copy reappears in src/ or route-resolver.mjs.
//
// Exported API (unchanged): EXECUTION_MODE_ORDER, EXECUTION_CONTRACTS,
// MODEL_TIER_BY_CONTRACT, ROUTE_EFFORTS, MODEL_TIER_EFFORT, resolveModelTier,
// CONTRACT_RISK_PROFILES, stripContractForConfig, buildExecutionContract,
// buildConfigContracts.
export {
  EXECUTION_MODE_ORDER,
  EXECUTION_CONTRACTS,
  MODEL_TIER_BY_CONTRACT,
  ROUTE_EFFORTS,
  MODEL_TIER_EFFORT,
  resolveModelTier,
  CONTRACT_RISK_PROFILES,
  stripContractForConfig,
  buildExecutionContract,
  buildConfigContracts,
  EXECUTION_PLAN_VERSION,
  SUPPORTED_PLAN_VERSIONS,
  isSupportedPlanVersion,
  planRequiredEvidence,
} from '../../template_project/.claude/ukit/index/execution-contracts.mjs';
