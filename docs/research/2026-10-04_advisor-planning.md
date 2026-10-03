# Advisor-driven planning: public precedents

Date: 2026-10-04
Scope: public README research only. No advisor text, private source, secrets or local paths were sent externally.

## Evidence

- [GitHub Spec Kit](https://github.com/github/spec-kit): visible README separates specify → plan → tasks → implement → converge; clarification, checklists and consistency analysis are optional quality gates. The README does **not** establish a mandatory requirement-to-test traceability matrix, detailed feasibility evaluation or candidate-plan ranking.
- [OpenSpec](https://github.com/Fission-AI/OpenSpec): visible README separates a proposal containing requirements/scenarios, technical design and an implementation checklist from the apply workflow. Apply implements and checks off tasks; archive closes the change. It explicitly supports brownfield projects, but the README does not prove a specific source-inspection procedure.

## UKit decisions (local policy, not upstream claims)

Use separate planning and implementation phases; inspect current source/git before choosing a plan; record every requirement's disposition and task/test linkage; compare alternatives where adaptation matters. A maximum of 10 active tasks and deliberate-future queue metadata are UKit policy, not claims about either upstream project. Documentation/test authoring during create does not authorize implementation or GREEN fixes.

## Limitations

WebFetch of public GitHub pages was available; searchGitHub and Exa were unavailable. Findings are scoped to rendered README content, not verified upstream runtime behavior. No benchmark or 100% implementation claim is inferred from these sources.
