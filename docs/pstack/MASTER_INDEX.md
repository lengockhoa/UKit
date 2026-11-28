# Master Research Index

> Generated inventory baseline: 2026-09-23
> Source: [`uKit_pstack_Master_v6.md`](uKit_pstack_Master_v6.md)
> Purpose: prove coverage of the research corpus without turning the corpus into runtime context.

> Note: commands in the Scope/storage proposals (`ukit explain …`, `ukit init`, `ukit config …`, `ukit learning status`, `ukit migrate`) are research proposals, not CLI. See `ukit --help` for the real command set.

## Coverage Contract

The master contains **18,375 lines**, **621 level-1 headings**, numbered sections **0–614**, a normalized catalog of **F001–F130**, and explicit intake catalogs for 23 playbooks, 24 skills, 2 subagents, and 23 principles. This index is exhaustive at level 1; named intake items are traced individually in [`TRACEABILITY.md`](TRACEABILITY.md).

Coverage means every research item has a destination or an explicit defer/reject decision. It does not mean every item becomes a module, command, skill, or runtime prompt. Current source and tests remain authoritative. M07 is a separately traced post-master extension and does not change this inventory.

## Part Map

| Part | Master lines | Main content | Controlled destination |
|---|---:|---|---|
| I | 1–3,308 | Playbook/workflow foundations, evidence, continuity, learning | Architectural principles and M01–M04 contracts |
| II | 3,309–5,310 | F001–F130 capability catalog and preliminary subsystem proposal | Individual rows in TRACEABILITY; consolidated into M01–M06 |
| III | 5,311–9,662 | Scope/storage/configuration hierarchy | Existing runtime config/storage and M04; speculative user-global layout deferred |
| IV | 9,663–12,357 | Four-core roles, routing, agents, budgets | Existing model/subagent policy through M01/M05; panels remain M06 |
| V | 12,358–14,801 | Skill routing, design automation, Arena/Swarm | M02 capability policy, M03 design depth, M06 experiments |
| VI | 14,802–18,375 | Full upstream intake and reduction guidance | Provenance and individual catalog rows; revalidate upstream before implementation |

## Traceability Keys

| Key | Meaning |
|---|---|
| `M01` | Unified route, Adaptive Rigor, Ceremony Budget, Fast Path, escalation |
| `M02` | Capability policy and daily bug/issue workflows |
| `M03` | Verification, evidence, precedent/novelty, conditional design/review |
| `M04` | Continuation, compact state, candidate learning, delta overlays |
| `M05` | Behavioral evaluation, cross-engine conformance, rollout |
| `M06` | Disabled advanced experiments |
| `Deferred` | Valuable but not justified in the master-derived core; entry gate is recorded in TRACEABILITY |
| `Rejected` | Conflicts with current UKit invariants or duplicates an owner |

## Exhaustive Level-1 Inventory

### I — Foundations and playbook research

| Line | Section | Coverage disposition | Detailed destination |
|---:|---|---|---|
| 1 | <code>uKit Playbook & pstack Learning Master Document</code> ([`uKit_pstack_Master_v6.md:1`](uKit_pstack_Master_v6.md#L1)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 13 | <code>0. Executive Summary</code> ([`uKit_pstack_Master_v6.md:13`](uKit_pstack_Master_v6.md#L13)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 101 | <code>1. Điều chỉnh quan trọng về Engine Mapping</code> ([`uKit_pstack_Master_v6.md:101`](uKit_pstack_Master_v6.md#L101)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 148 | <code>2. pstack nên được xem như Research Source</code> ([`uKit_pstack_Master_v6.md:148`](uKit_pstack_Master_v6.md#L148)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 183 | <code>3. Những concept đáng học nhất từ pstack</code> ([`uKit_pstack_Master_v6.md:183`](uKit_pstack_Master_v6.md#L183)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 218 | <code>4. Mode → Playbook → Skill Architecture</code> ([`uKit_pstack_Master_v6.md:218`](uKit_pstack_Master_v6.md#L218)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 248 | <code>5. Principle khác Playbook và Skill thế nào</code> ([`uKit_pstack_Master_v6.md:248`](uKit_pstack_Master_v6.md#L248)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 349 | <code>6. Playbook không chỉ là "sách lập trình"</code> ([`uKit_pstack_Master_v6.md:349`](uKit_pstack_Master_v6.md#L349)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 368 | <code>7. Playbook phải là Executable Specification</code> ([`uKit_pstack_Master_v6.md:368`](uKit_pstack_Master_v6.md#L368)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 415 | <code>8. Vì sao Playbook giúp agent ổn định hơn</code> ([`uKit_pstack_Master_v6.md:415`](uKit_pstack_Master_v6.md#L415)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 445 | <code>9. Static Playbook</code> ([`uKit_pstack_Master_v6.md:445`](uKit_pstack_Master_v6.md#L445)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 461 | <code>10. Bộ Static Playbook căn bản cho uKit</code> ([`uKit_pstack_Master_v6.md:461`](uKit_pstack_Master_v6.md#L461)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 527 | <code>11. Static Playbook không nên framework-specific quá sớm</code> ([`uKit_pstack_Master_v6.md:527`](uKit_pstack_Master_v6.md#L527)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 570 | <code>12. Nguồn để xây Static Playbook căn bản</code> ([`uKit_pstack_Master_v6.md:570`](uKit_pstack_Master_v6.md#L570)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 613 | <code>13. pstack nên cung cấp gì cho Static Playbook</code> ([`uKit_pstack_Master_v6.md:613`](uKit_pstack_Master_v6.md#L613)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 639 | <code>14. Google Engineering Practices nên cung cấp gì</code> ([`uKit_pstack_Master_v6.md:639`](uKit_pstack_Master_v6.md#L639)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 664 | <code>15. Google SRE nên cung cấp gì</code> ([`uKit_pstack_Master_v6.md:664`](uKit_pstack_Master_v6.md#L664)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 689 | <code>16. uKit Playbook Standard</code> ([`uKit_pstack_Master_v6.md:689`](uKit_pstack_Master_v6.md#L689)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 766 | <code>17. Building Block</code> ([`uKit_pstack_Master_v6.md:766`](uKit_pstack_Master_v6.md#L766)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 793 | <code>18. Building Block Contract</code> ([`uKit_pstack_Master_v6.md:793`](uKit_pstack_Master_v6.md#L793)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 838 | <code>19. Composed Playbook</code> ([`uKit_pstack_Master_v6.md:838`](uKit_pstack_Master_v6.md#L838)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 868 | <code>20. Ví dụ Composed Playbook</code> ([`uKit_pstack_Master_v6.md:868`](uKit_pstack_Master_v6.md#L868)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 914 | <code>21. Dependency-aware Composition</code> ([`uKit_pstack_Master_v6.md:914`](uKit_pstack_Master_v6.md#L914)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 957 | <code>22. Composition Rules</code> ([`uKit_pstack_Master_v6.md:957`](uKit_pstack_Master_v6.md#L957)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 997 | <code>23. PBIR — Playbook Intermediate Representation</code> ([`uKit_pstack_Master_v6.md:997`](uKit_pstack_Master_v6.md#L997)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,046 | <code>24. Dynamic Playbook</code> ([`uKit_pstack_Master_v6.md:1046`](uKit_pstack_Master_v6.md#L1046)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,066 | <code>25. Dynamic Playbook Builder</code> ([`uKit_pstack_Master_v6.md:1066`](uKit_pstack_Master_v6.md#L1066)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,104 | <code>26. Definition of Done phải có trước Dynamic Workflow</code> ([`uKit_pstack_Master_v6.md:1104`](uKit_pstack_Master_v6.md#L1104)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,123 | <code>27. Dynamic Workflow Validator</code> ([`uKit_pstack_Master_v6.md:1123`](uKit_pstack_Master_v6.md#L1123)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,142 | <code>28. Dynamic → Static Promotion</code> ([`uKit_pstack_Master_v6.md:1142`](uKit_pstack_Master_v6.md#L1142)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,166 | <code>29. Static / Composed / Dynamic không phải ba engine riêng</code> ([`uKit_pstack_Master_v6.md:1166`](uKit_pstack_Master_v6.md#L1166)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,184 | <code>30. Router chọn loại Playbook</code> ([`uKit_pstack_Master_v6.md:1184`](uKit_pstack_Master_v6.md#L1184)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,215 | <code>31. Primary Intent + Modifiers</code> ([`uKit_pstack_Master_v6.md:1215`](uKit_pstack_Master_v6.md#L1215)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,240 | <code>32. Playbook Layers</code> ([`uKit_pstack_Master_v6.md:1240`](uKit_pstack_Master_v6.md#L1240)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,274 | <code>33. Engine-neutral Design</code> ([`uKit_pstack_Master_v6.md:1274`](uKit_pstack_Master_v6.md#L1274)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,295 | <code>34. Claude Code / OMP / Codex chỉ là Runtime</code> ([`uKit_pstack_Master_v6.md:1295`](uKit_pstack_Master_v6.md#L1295)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,324 | <code>35. Model Role Routing</code> ([`uKit_pstack_Master_v6.md:1324`](uKit_pstack_Master_v6.md#L1324)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,358 | <code>36. Step State Machine</code> ([`uKit_pstack_Master_v6.md:1358`](uKit_pstack_Master_v6.md#L1358)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,383 | <code>37. Resume / Session Pickup</code> ([`uKit_pstack_Master_v6.md:1383`](uKit_pstack_Master_v6.md#L1383)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,405 | <code>38. Handoff Contract</code> ([`uKit_pstack_Master_v6.md:1405`](uKit_pstack_Master_v6.md#L1405)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,434 | <code>39. Evidence Ledger</code> ([`uKit_pstack_Master_v6.md:1434`](uKit_pstack_Master_v6.md#L1434)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,457 | <code>40. Completion Predicate</code> ([`uKit_pstack_Master_v6.md:1457`](uKit_pstack_Master_v6.md#L1457)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,493 | <code>41. Confidence Levels</code> ([`uKit_pstack_Master_v6.md:1493`](uKit_pstack_Master_v6.md#L1493)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,513 | <code>42. Playbook Versioning</code> ([`uKit_pstack_Master_v6.md:1513`](uKit_pstack_Master_v6.md#L1513)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,525 | <code>43. Playbook Maturity</code> ([`uKit_pstack_Master_v6.md:1525`](uKit_pstack_Master_v6.md#L1525)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,548 | <code>44. Source Provenance</code> ([`uKit_pstack_Master_v6.md:1548`](uKit_pstack_Master_v6.md#L1548)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,566 | <code>45. Candidate Registry</code> ([`uKit_pstack_Master_v6.md:1566`](uKit_pstack_Master_v6.md#L1566)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,592 | <code>46. Eval Playbook</code> ([`uKit_pstack_Master_v6.md:1592`](uKit_pstack_Master_v6.md#L1592)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,621 | <code>47. Playbook Linter</code> ([`uKit_pstack_Master_v6.md:1621`](uKit_pstack_Master_v6.md#L1621)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,637 | <code>48. Playbook Explainability</code> ([`uKit_pstack_Master_v6.md:1637`](uKit_pstack_Master_v6.md#L1637)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,660 | <code>49. Project-Level Extension</code> ([`uKit_pstack_Master_v6.md:1660`](uKit_pstack_Master_v6.md#L1660)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,679 | <code>50. Domain Packs</code> ([`uKit_pstack_Master_v6.md:1679`](uKit_pstack_Master_v6.md#L1679)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,705 | <code>51. Self-Improving Playbook — Ý tưởng trung tâm</code> ([`uKit_pstack_Master_v6.md:1705`](uKit_pstack_Master_v6.md#L1705)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,717 | <code>52. Boundary học không nên là "computer"</code> ([`uKit_pstack_Master_v6.md:1717`](uKit_pstack_Master_v6.md#L1717)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,750 | <code>53. Multi-Scope Learning</code> ([`uKit_pstack_Master_v6.md:1750`](uKit_pstack_Master_v6.md#L1750)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,776 | <code>54. Global uKit Playbook</code> ([`uKit_pstack_Master_v6.md:1776`](uKit_pstack_Master_v6.md#L1776)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,805 | <code>55. User Playbook / User Overlay</code> ([`uKit_pstack_Master_v6.md:1805`](uKit_pstack_Master_v6.md#L1805)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,855 | <code>56. Project Overlay</code> ([`uKit_pstack_Master_v6.md:1855`](uKit_pstack_Master_v6.md#L1855)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,878 | <code>57. Machine Profile</code> ([`uKit_pstack_Master_v6.md:1878`](uKit_pstack_Master_v6.md#L1878)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,906 | <code>58. Session / Task Scope</code> ([`uKit_pstack_Master_v6.md:1906`](uKit_pstack_Master_v6.md#L1906)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,920 | <code>59. Learning Scope Classification</code> ([`uKit_pstack_Master_v6.md:1920`](uKit_pstack_Master_v6.md#L1920)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,960 | <code>60. Promotion Ladder</code> ([`uKit_pstack_Master_v6.md:1960`](uKit_pstack_Master_v6.md#L1960)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 1,982 | <code>61. LenK Example</code> ([`uKit_pstack_Master_v6.md:1982`](uKit_pstack_Master_v6.md#L1982)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,018 | <code>62. Tridl Example</code> ([`uKit_pstack_Master_v6.md:2018`](uKit_pstack_Master_v6.md#L2018)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,046 | <code>63. Conflict Resolution</code> ([`uKit_pstack_Master_v6.md:2046`](uKit_pstack_Master_v6.md#L2046)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,064 | <code>64. Học bằng Delta, không học bằng Fork</code> ([`uKit_pstack_Master_v6.md:2064`](uKit_pstack_Master_v6.md#L2064)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,093 | <code>65. Candidate vs Stable</code> ([`uKit_pstack_Master_v6.md:2093`](uKit_pstack_Master_v6.md#L2093)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,118 | <code>66. Project Learning cũng cần Candidate / Stable</code> ([`uKit_pstack_Master_v6.md:2118`](uKit_pstack_Master_v6.md#L2118)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,134 | <code>67. Experience Analyzer</code> ([`uKit_pstack_Master_v6.md:2134`](uKit_pstack_Master_v6.md#L2134)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,154 | <code>68. Dynamic Playbook Learning</code> ([`uKit_pstack_Master_v6.md:2154`](uKit_pstack_Master_v6.md#L2154)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,179 | <code>69. AI không nên sửa Stable Playbook trực tiếp</code> ([`uKit_pstack_Master_v6.md:2179`](uKit_pstack_Master_v6.md#L2179)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,210 | <code>70. Learning Record Example</code> ([`uKit_pstack_Master_v6.md:2210`](uKit_pstack_Master_v6.md#L2210)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,231 | <code>71. User Profile vs User Playbook</code> ([`uKit_pstack_Master_v6.md:2231`](uKit_pstack_Master_v6.md#L2231)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,249 | <code>72. Global Knowledge vs Global Playbook</code> ([`uKit_pstack_Master_v6.md:2249`](uKit_pstack_Master_v6.md#L2249)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,266 | <code>73. "Sách dạy agent" nên là một Stack</code> ([`uKit_pstack_Master_v6.md:2266`](uKit_pstack_Master_v6.md#L2266)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,282 | <code>74. Multi-Agent Deliberation</code> ([`uKit_pstack_Master_v6.md:2282`](uKit_pstack_Master_v6.md#L2282)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,325 | <code>75. Swarm nên dùng ở đâu</code> ([`uKit_pstack_Master_v6.md:2325`](uKit_pstack_Master_v6.md#L2325)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,341 | <code>76. Role Contracts cho Agent</code> ([`uKit_pstack_Master_v6.md:2341`](uKit_pstack_Master_v6.md#L2341)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,361 | <code>77. Principle Registry</code> ([`uKit_pstack_Master_v6.md:2361`](uKit_pstack_Master_v6.md#L2361)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,389 | <code>78. Evidence-Based Completion</code> ([`uKit_pstack_Master_v6.md:2389`](uKit_pstack_Master_v6.md#L2389)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,403 | <code>79. Unslope / Minimalism Pass</code> ([`uKit_pstack_Master_v6.md:2403`](uKit_pstack_Master_v6.md#L2403)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,428 | <code>80. Session Pickup</code> ([`uKit_pstack_Master_v6.md:2428`](uKit_pstack_Master_v6.md#L2428)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,443 | <code>81. Pause / Handoff</code> ([`uKit_pstack_Master_v6.md:2443`](uKit_pstack_Master_v6.md#L2443)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,461 | <code>82. Autonomous Run</code> ([`uKit_pstack_Master_v6.md:2461`](uKit_pstack_Master_v6.md#L2461)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,479 | <code>83. Permission không nên nằm cứng trong Playbook</code> ([`uKit_pstack_Master_v6.md:2479`](uKit_pstack_Master_v6.md#L2479)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,495 | <code>84. Failure Recovery</code> ([`uKit_pstack_Master_v6.md:2495`](uKit_pstack_Master_v6.md#L2495)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,520 | <code>85. Escalation</code> ([`uKit_pstack_Master_v6.md:2520`](uKit_pstack_Master_v6.md#L2520)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,542 | <code>86. Replanning</code> ([`uKit_pstack_Master_v6.md:2542`](uKit_pstack_Master_v6.md#L2542)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,558 | <code>87. Decision Log</code> ([`uKit_pstack_Master_v6.md:2558`](uKit_pstack_Master_v6.md#L2558)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,575 | <code>88. Learning Loop</code> ([`uKit_pstack_Master_v6.md:2575`](uKit_pstack_Master_v6.md#L2575)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,597 | <code>89. Dynamic không phải User-specific mặc định</code> ([`uKit_pstack_Master_v6.md:2597`](uKit_pstack_Master_v6.md#L2597)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,614 | <code>90. User-specific Dynamic Patterns</code> ([`uKit_pstack_Master_v6.md:2614`](uKit_pstack_Master_v6.md#L2614)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,632 | <code>91. Personal Playbook không nên tách khỏi Global Base</code> ([`uKit_pstack_Master_v6.md:2632`](uKit_pstack_Master_v6.md#L2632)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,652 | <code>92. Project Learning không nên leak sang User</code> ([`uKit_pstack_Master_v6.md:2652`](uKit_pstack_Master_v6.md#L2652)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,670 | <code>93. User Learning không nên leak sang Global</code> ([`uKit_pstack_Master_v6.md:2670`](uKit_pstack_Master_v6.md#L2670)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,684 | <code>94. Computer Scope chỉ chứa Environment Capability</code> ([`uKit_pstack_Master_v6.md:2684`](uKit_pstack_Master_v6.md#L2684)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,707 | <code>95. Runtime Resolution</code> ([`uKit_pstack_Master_v6.md:2707`](uKit_pstack_Master_v6.md#L2707)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,736 | <code>96. Proposed Directory Model</code> ([`uKit_pstack_Master_v6.md:2736`](uKit_pstack_Master_v6.md#L2736)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,781 | <code>97. Static Playbook Example — Bug Fix</code> ([`uKit_pstack_Master_v6.md:2781`](uKit_pstack_Master_v6.md#L2781)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,807 | <code>98. Static Playbook Example — Feature</code> ([`uKit_pstack_Master_v6.md:2807`](uKit_pstack_Master_v6.md#L2807)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,831 | <code>99. Static Playbook Example — Refactor</code> ([`uKit_pstack_Master_v6.md:2831`](uKit_pstack_Master_v6.md#L2831)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,851 | <code>100. Composed Example — Feature + Migration</code> ([`uKit_pstack_Master_v6.md:2851`](uKit_pstack_Master_v6.md#L2851)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,877 | <code>101. Composed Example — Bug Fix + Performance</code> ([`uKit_pstack_Master_v6.md:2877`](uKit_pstack_Master_v6.md#L2877)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,901 | <code>102. Dynamic Example</code> ([`uKit_pstack_Master_v6.md:2901`](uKit_pstack_Master_v6.md#L2901)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,939 | <code>103. Risk-aware Dynamic</code> ([`uKit_pstack_Master_v6.md:2939`](uKit_pstack_Master_v6.md#L2939)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 2,961 | <code>104. P0 Implementation Proposal</code> ([`uKit_pstack_Master_v6.md:2961`](uKit_pstack_Master_v6.md#L2961)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,005 | <code>105. P1 — Extract Building Blocks</code> ([`uKit_pstack_Master_v6.md:3005`](uKit_pstack_Master_v6.md#L3005)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,023 | <code>106. P2 — Composed Playbook</code> ([`uKit_pstack_Master_v6.md:3023`](uKit_pstack_Master_v6.md#L3023)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,035 | <code>107. P3 — Dynamic Playbook</code> ([`uKit_pstack_Master_v6.md:3035`](uKit_pstack_Master_v6.md#L3035)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,048 | <code>108. P4 — Self-Improvement</code> ([`uKit_pstack_Master_v6.md:3048`](uKit_pstack_Master_v6.md#L3048)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,063 | <code>109. Không nên làm</code> ([`uKit_pstack_Master_v6.md:3063`](uKit_pstack_Master_v6.md#L3063)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,082 | <code>110. Recommended Mental Model</code> ([`uKit_pstack_Master_v6.md:3082`](uKit_pstack_Master_v6.md#L3082)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,131 | <code>111. Central Design Thesis</code> ([`uKit_pstack_Master_v6.md:3131`](uKit_pstack_Master_v6.md#L3131)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,174 | <code>112. Open Questions cho các vòng discuss tiếp theo</code> ([`uKit_pstack_Master_v6.md:3174`](uKit_pstack_Master_v6.md#L3174)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,209 | <code>113. Next Recommended Deep-Dive</code> ([`uKit_pstack_Master_v6.md:3209`](uKit_pstack_Master_v6.md#L3209)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,250 | <code>114. References / Research Seeds</code> ([`uKit_pstack_Master_v6.md:3250`](uKit_pstack_Master_v6.md#L3250)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |
| 3,275 | <code>115. Working Rule for Future Discussions</code> ([`uKit_pstack_Master_v6.md:3275`](uKit_pstack_Master_v6.md#L3275)) | Cross-cutting research baseline | ARCHITECTURE, CONTRACTS, M01–M04 stream specs |

### II — Capability catalog F001–F130

| Line | Section | Coverage disposition | Detailed destination |
|---:|---|---|---|
| 3,309 | <code>PART II — pstack Feature Catalog for uKit</code> ([`uKit_pstack_Master_v6.md:3309`](uKit_pstack_Master_v6.md#L3309)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,319 | <code>116. Feature Taxonomy Overview</code> ([`uKit_pstack_Master_v6.md:3319`](uKit_pstack_Master_v6.md#L3319)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,348 | <code>117. A — Task Routing & Modes</code> ([`uKit_pstack_Master_v6.md:3348`](uKit_pstack_Master_v6.md#L3348)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,472 | <code>118. B — Playbook System</code> ([`uKit_pstack_Master_v6.md:3472`](uKit_pstack_Master_v6.md#L3472)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,497 | <code>119. C — Principle System</code> ([`uKit_pstack_Master_v6.md:3497`](uKit_pstack_Master_v6.md#L3497)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,661 | <code>120. D — Code Understanding</code> ([`uKit_pstack_Master_v6.md:3661`](uKit_pstack_Master_v6.md#L3661)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,758 | <code>121. E — Design & Architecture</code> ([`uKit_pstack_Master_v6.md:3758`](uKit_pstack_Master_v6.md#L3758)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,860 | <code>122. F — Multi-Agent / Parallelism</code> ([`uKit_pstack_Master_v6.md:3860`](uKit_pstack_Master_v6.md#L3860)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 3,973 | <code>123. G — Verification & Evidence</code> ([`uKit_pstack_Master_v6.md:3973`](uKit_pstack_Master_v6.md#L3973)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,086 | <code>124. H — Coding Quality / Cleanup</code> ([`uKit_pstack_Master_v6.md:4086`](uKit_pstack_Master_v6.md#L4086)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,156 | <code>125. I — Session Continuity</code> ([`uKit_pstack_Master_v6.md:4156`](uKit_pstack_Master_v6.md#L4156)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,208 | <code>126. J — Autonomous Execution</code> ([`uKit_pstack_Master_v6.md:4208`](uKit_pstack_Master_v6.md#L4208)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,282 | <code>127. K — Model / Role Routing</code> ([`uKit_pstack_Master_v6.md:4282`](uKit_pstack_Master_v6.md#L4282)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,355 | <code>128. L — Personalization / Learning</code> ([`uKit_pstack_Master_v6.md:4355`](uKit_pstack_Master_v6.md#L4355)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,471 | <code>129. M — Review / Shipping</code> ([`uKit_pstack_Master_v6.md:4471`](uKit_pstack_Master_v6.md#L4471)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,543 | <code>130. N — Runtime / Performance Forensics</code> ([`uKit_pstack_Master_v6.md:4543`](uKit_pstack_Master_v6.md#L4543)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,623 | <code>131. O — Tooling / Leverage</code> ([`uKit_pstack_Master_v6.md:4623`](uKit_pstack_Master_v6.md#L4623)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,682 | <code>132. P — Documentation & Communication</code> ([`uKit_pstack_Master_v6.md:4682`](uKit_pstack_Master_v6.md#L4682)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,741 | <code>133. Q — Safety / Isolation</code> ([`uKit_pstack_Master_v6.md:4741`](uKit_pstack_Master_v6.md#L4741)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,803 | <code>134. R — Evaluation & Improvement</code> ([`uKit_pstack_Master_v6.md:4803`](uKit_pstack_Master_v6.md#L4803)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 4,885 | <code>135. S — Advanced Architecture Ideas Derived from pstack</code> ([`uKit_pstack_Master_v6.md:4885`](uKit_pstack_Master_v6.md#L4885)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 5,067 | <code>136. Feature Group Summary</code> ([`uKit_pstack_Master_v6.md:5067`](uKit_pstack_Master_v6.md#L5067)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 5,101 | <code>137. Proposed uKit Subsystems</code> ([`uKit_pstack_Master_v6.md:5101`](uKit_pstack_Master_v6.md#L5101)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 5,126 | <code>138. Adoption Matrix</code> ([`uKit_pstack_Master_v6.md:5126`](uKit_pstack_Master_v6.md#L5126)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 5,162 | <code>139. Recommended Next Deep-Dive Order</code> ([`uKit_pstack_Master_v6.md:5162`](uKit_pstack_Master_v6.md#L5162)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 5,217 | <code>140. Key Architectural Principle</code> ([`uKit_pstack_Master_v6.md:5217`](uKit_pstack_Master_v6.md#L5217)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |
| 5,285 | <code>141. Current Master Thesis</code> ([`uKit_pstack_Master_v6.md:5285`](uKit_pstack_Master_v6.md#L5285)) | Normalized capability catalog | TRACEABILITY; M01–M06 owner decision |

### III — Scope, storage, and configuration

| Line | Section | Coverage disposition | Detailed destination |
|---:|---|---|---|
| 5,311 | <code>PART III — uKit Scope, Storage & Configuration Hierarchy</code> ([`uKit_pstack_Master_v6.md:5311`](uKit_pstack_Master_v6.md#L5311)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,343 | <code>142. Vì sao uKit cần User-level và Project-level ngay từ bây giờ</code> ([`uKit_pstack_Master_v6.md:5343`](uKit_pstack_Master_v6.md#L5343)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,391 | <code>143. User Home Standard</code> ([`uKit_pstack_Master_v6.md:5391`](uKit_pstack_Master_v6.md#L5391)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,456 | <code>144. Vì sao không nên phụ thuộc trực tiếp vào `$HOME`</code> ([`uKit_pstack_Master_v6.md:5456`](uKit_pstack_Master_v6.md#L5456)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,489 | <code>145. Project-level `.ukit`</code> ([`uKit_pstack_Master_v6.md:5489`](uKit_pstack_Master_v6.md#L5489)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,529 | <code>146. User Scope vs Project Scope</code> ([`uKit_pstack_Master_v6.md:5529`](uKit_pstack_Master_v6.md#L5529)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,567 | <code>147. Machine Scope là dimension riêng</code> ([`uKit_pstack_Master_v6.md:5567`](uKit_pstack_Master_v6.md#L5567)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,614 | <code>148. Session / Task Scope</code> ([`uKit_pstack_Master_v6.md:5614`](uKit_pstack_Master_v6.md#L5614)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,633 | <code>149. Scope Stack</code> ([`uKit_pstack_Master_v6.md:5633`](uKit_pstack_Master_v6.md#L5633)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,663 | <code>150. Precedence không đơn giản là "file dưới ghi đè file trên"</code> ([`uKit_pstack_Master_v6.md:5663`](uKit_pstack_Master_v6.md#L5663)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,708 | <code>151. Proposed Semantic Types</code> ([`uKit_pstack_Master_v6.md:5708`](uKit_pstack_Master_v6.md#L5708)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,772 | <code>152. Conflict Priority</code> ([`uKit_pstack_Master_v6.md:5772`](uKit_pstack_Master_v6.md#L5772)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,810 | <code>153. Example Resolution</code> ([`uKit_pstack_Master_v6.md:5810`](uKit_pstack_Master_v6.md#L5810)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,857 | <code>154. User Home Layout — Proposed</code> ([`uKit_pstack_Master_v6.md:5857`](uKit_pstack_Master_v6.md#L5857)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,913 | <code>155. User Profile</code> ([`uKit_pstack_Master_v6.md:5913`](uKit_pstack_Master_v6.md#L5913)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,941 | <code>156. User Playbook Overlay</code> ([`uKit_pstack_Master_v6.md:5941`](uKit_pstack_Master_v6.md#L5941)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,969 | <code>157. User Principle Overrides</code> ([`uKit_pstack_Master_v6.md:5969`](uKit_pstack_Master_v6.md#L5969)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 5,988 | <code>158. User Custom Skills</code> ([`uKit_pstack_Master_v6.md:5988`](uKit_pstack_Master_v6.md#L5988)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,018 | <code>159. Project `.ukit` Layout — Proposed</code> ([`uKit_pstack_Master_v6.md:6018`](uKit_pstack_Master_v6.md#L6018)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,044 | <code>160. Shared Project Data vs Local Project Data</code> ([`uKit_pstack_Master_v6.md:6044`](uKit_pstack_Master_v6.md#L6044)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,078 | <code>161. Suggested `.gitignore`</code> ([`uKit_pstack_Master_v6.md:6078`](uKit_pstack_Master_v6.md#L6078)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,103 | <code>162. Project Shared Config Example</code> ([`uKit_pstack_Master_v6.md:6103`](uKit_pstack_Master_v6.md#L6103)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,137 | <code>163. Project Rule Example</code> ([`uKit_pstack_Master_v6.md:6137`](uKit_pstack_Master_v6.md#L6137)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,159 | <code>164. Project Playbook Overlay Example</code> ([`uKit_pstack_Master_v6.md:6159`](uKit_pstack_Master_v6.md#L6159)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,180 | <code>165. Project Local Scope</code> ([`uKit_pstack_Master_v6.md:6180`](uKit_pstack_Master_v6.md#L6180)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,212 | <code>166. Vì sao cần Local Project Scope</code> ([`uKit_pstack_Master_v6.md:6212`](uKit_pstack_Master_v6.md#L6212)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,236 | <code>167. Project Root Discovery</code> ([`uKit_pstack_Master_v6.md:6236`](uKit_pstack_Master_v6.md#L6236)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,275 | <code>168. `.ukit` Should Define Project Root</code> ([`uKit_pstack_Master_v6.md:6275`](uKit_pstack_Master_v6.md#L6275)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,291 | <code>169. Nested `.ukit` trong Monorepo</code> ([`uKit_pstack_Master_v6.md:6291`](uKit_pstack_Master_v6.md#L6291)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,335 | <code>170. Future Workspace / Package Scope</code> ([`uKit_pstack_Master_v6.md:6335`](uKit_pstack_Master_v6.md#L6335)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,367 | <code>171. Namespace phải thống nhất</code> ([`uKit_pstack_Master_v6.md:6367`](uKit_pstack_Master_v6.md#L6367)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,399 | <code>172. XDG có nên dùng không?</code> ([`uKit_pstack_Master_v6.md:6399`](uKit_pstack_Master_v6.md#L6399)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,433 | <code>173. Windows Standard</code> ([`uKit_pstack_Master_v6.md:6433`](uKit_pstack_Master_v6.md#L6433)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,459 | <code>174. `~` chỉ là Presentation Syntax</code> ([`uKit_pstack_Master_v6.md:6459`](uKit_pstack_Master_v6.md#L6459)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,481 | <code>175. Environment Overrides</code> ([`uKit_pstack_Master_v6.md:6481`](uKit_pstack_Master_v6.md#L6481)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,516 | <code>176. Project Directory Override</code> ([`uKit_pstack_Master_v6.md:6516`](uKit_pstack_Master_v6.md#L6516)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,534 | <code>177. Profile Support</code> ([`uKit_pstack_Master_v6.md:6534`](uKit_pstack_Master_v6.md#L6534)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,560 | <code>178. Multi-User trên cùng Computer</code> ([`uKit_pstack_Master_v6.md:6560`](uKit_pstack_Master_v6.md#L6560)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,581 | <code>179. User ID không nên phụ thuộc username OS</code> ([`uKit_pstack_Master_v6.md:6581`](uKit_pstack_Master_v6.md#L6581)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,602 | <code>180. Machine ID</code> ([`uKit_pstack_Master_v6.md:6602`](uKit_pstack_Master_v6.md#L6602)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,635 | <code>181. Machine Capability Detection</code> ([`uKit_pstack_Master_v6.md:6635`](uKit_pstack_Master_v6.md#L6635)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,667 | <code>182. Machine Capability Cache</code> ([`uKit_pstack_Master_v6.md:6667`](uKit_pstack_Master_v6.md#L6667)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,687 | <code>183. User ≠ Machine ≠ Project</code> ([`uKit_pstack_Master_v6.md:6687`](uKit_pstack_Master_v6.md#L6687)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,710 | <code>184. Project Identity</code> ([`uKit_pstack_Master_v6.md:6710`](uKit_pstack_Master_v6.md#L6710)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,734 | <code>185. Repo Clone và Project Learning</code> ([`uKit_pstack_Master_v6.md:6734`](uKit_pstack_Master_v6.md#L6734)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,769 | <code>186. User Learning Cross-Project</code> ([`uKit_pstack_Master_v6.md:6769`](uKit_pstack_Master_v6.md#L6769)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,789 | <code>187. Project Learning Flow</code> ([`uKit_pstack_Master_v6.md:6789`](uKit_pstack_Master_v6.md#L6789)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,807 | <code>188. User Learning Flow</code> ([`uKit_pstack_Master_v6.md:6807`](uKit_pstack_Master_v6.md#L6807)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,827 | <code>189. Global Learning Flow</code> ([`uKit_pstack_Master_v6.md:6827`](uKit_pstack_Master_v6.md#L6827)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,845 | <code>190. Session Learning Flow</code> ([`uKit_pstack_Master_v6.md:6845`](uKit_pstack_Master_v6.md#L6845)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,863 | <code>191. Scope Classification Example 1</code> ([`uKit_pstack_Master_v6.md:6863`](uKit_pstack_Master_v6.md#L6863)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,886 | <code>192. Scope Classification Example 2</code> ([`uKit_pstack_Master_v6.md:6886`](uKit_pstack_Master_v6.md#L6886)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,907 | <code>193. Scope Classification Example 3</code> ([`uKit_pstack_Master_v6.md:6907`](uKit_pstack_Master_v6.md#L6907)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,928 | <code>194. Scope Classification Example 4</code> ([`uKit_pstack_Master_v6.md:6928`](uKit_pstack_Master_v6.md#L6928)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,946 | <code>195. Resolved Configuration Object</code> ([`uKit_pstack_Master_v6.md:6946`](uKit_pstack_Master_v6.md#L6946)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 6,997 | <code>196. Resolver phải ghi provenance</code> ([`uKit_pstack_Master_v6.md:6997`](uKit_pstack_Master_v6.md#L6997)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,013 | <code>197. `ukit explain config`</code> ([`uKit_pstack_Master_v6.md:7013`](uKit_pstack_Master_v6.md#L7013)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,037 | <code>198. `ukit doctor`</code> ([`uKit_pstack_Master_v6.md:7037`](uKit_pstack_Master_v6.md#L7037)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,088 | <code>199. `ukit init --user`</code> ([`uKit_pstack_Master_v6.md:7088`](uKit_pstack_Master_v6.md#L7088)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,112 | <code>200. `ukit init`</code> ([`uKit_pstack_Master_v6.md:7112`](uKit_pstack_Master_v6.md#L7112)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,142 | <code>201. Auto-bootstrap</code> ([`uKit_pstack_Master_v6.md:7142`](uKit_pstack_Master_v6.md#L7142)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,173 | <code>202. P0 Minimal Folder Layout</code> ([`uKit_pstack_Master_v6.md:7173`](uKit_pstack_Master_v6.md#L7173)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,200 | <code>203. Lazy Directory Creation</code> ([`uKit_pstack_Master_v6.md:7200`](uKit_pstack_Master_v6.md#L7200)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,218 | <code>204. Schema Versioning</code> ([`uKit_pstack_Master_v6.md:7218`](uKit_pstack_Master_v6.md#L7218)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,230 | <code>205. Config Migration</code> ([`uKit_pstack_Master_v6.md:7230`](uKit_pstack_Master_v6.md#L7230)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,246 | <code>206. Backward Compatibility</code> ([`uKit_pstack_Master_v6.md:7246`](uKit_pstack_Master_v6.md#L7246)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,260 | <code>207. Atomic Writes</code> ([`uKit_pstack_Master_v6.md:7260`](uKit_pstack_Master_v6.md#L7260)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,276 | <code>208. Locking / Concurrent Agents</code> ([`uKit_pstack_Master_v6.md:7276`](uKit_pstack_Master_v6.md#L7276)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,299 | <code>209. Append-only Event Log Option</code> ([`uKit_pstack_Master_v6.md:7299`](uKit_pstack_Master_v6.md#L7299)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,327 | <code>210. User Learning Auditability</code> ([`uKit_pstack_Master_v6.md:7327`](uKit_pstack_Master_v6.md#L7327)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,348 | <code>211. Project Learning Auditability</code> ([`uKit_pstack_Master_v6.md:7348`](uKit_pstack_Master_v6.md#L7348)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,365 | <code>212. Playbook Scope Resolution</code> ([`uKit_pstack_Master_v6.md:7365`](uKit_pstack_Master_v6.md#L7365)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,399 | <code>213. Principle Scope Resolution</code> ([`uKit_pstack_Master_v6.md:7399`](uKit_pstack_Master_v6.md#L7399)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,431 | <code>214. Skill Scope Resolution</code> ([`uKit_pstack_Master_v6.md:7431`](uKit_pstack_Master_v6.md#L7431)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,446 | <code>215. Skill Shadowing</code> ([`uKit_pstack_Master_v6.md:7446`](uKit_pstack_Master_v6.md#L7446)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,476 | <code>216. Namespacing Skills</code> ([`uKit_pstack_Master_v6.md:7476`](uKit_pstack_Master_v6.md#L7476)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,490 | <code>217. Namespacing Playbooks</code> ([`uKit_pstack_Master_v6.md:7490`](uKit_pstack_Master_v6.md#L7490)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,504 | <code>218. Namespacing Principles</code> ([`uKit_pstack_Master_v6.md:7504`](uKit_pstack_Master_v6.md#L7504)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,516 | <code>219. Project Shared Knowledge</code> ([`uKit_pstack_Master_v6.md:7516`](uKit_pstack_Master_v6.md#L7516)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,538 | <code>220. Project Memory vs Knowledge</code> ([`uKit_pstack_Master_v6.md:7538`](uKit_pstack_Master_v6.md#L7538)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,556 | <code>221. User Memory vs User Preference</code> ([`uKit_pstack_Master_v6.md:7556`](uKit_pstack_Master_v6.md#L7556)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,574 | <code>222. Secret Handling</code> ([`uKit_pstack_Master_v6.md:7574`](uKit_pstack_Master_v6.md#L7574)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,602 | <code>223. File Permissions</code> ([`uKit_pstack_Master_v6.md:7602`](uKit_pstack_Master_v6.md#L7602)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,618 | <code>224. Portable Export</code> ([`uKit_pstack_Master_v6.md:7618`](uKit_pstack_Master_v6.md#L7618)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,647 | <code>225. Import Profile</code> ([`uKit_pstack_Master_v6.md:7647`](uKit_pstack_Master_v6.md#L7647)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,661 | <code>226. Sync Strategy</code> ([`uKit_pstack_Master_v6.md:7661`](uKit_pstack_Master_v6.md#L7661)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,686 | <code>227. Why Project `.ukit` Should Be Git-friendly</code> ([`uKit_pstack_Master_v6.md:7686`](uKit_pstack_Master_v6.md#L7686)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,710 | <code>228. Why Runtime State Should Not Be Git-friendly</code> ([`uKit_pstack_Master_v6.md:7710`](uKit_pstack_Master_v6.md#L7710)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,735 | <code>229. PROJECT.md Role</code> ([`uKit_pstack_Master_v6.md:7735`](uKit_pstack_Master_v6.md#L7735)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,756 | <code>230. Structured + Human-readable Hybrid</code> ([`uKit_pstack_Master_v6.md:7756`](uKit_pstack_Master_v6.md#L7756)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,774 | <code>231. Precedence Example — LenK + uKit</code> ([`uKit_pstack_Master_v6.md:7774`](uKit_pstack_Master_v6.md#L7774)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,831 | <code>232. Cross-engine implication</code> ([`uKit_pstack_Master_v6.md:7831`](uKit_pstack_Master_v6.md#L7831)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,855 | <code>233. Engine-specific Settings</code> ([`uKit_pstack_Master_v6.md:7855`](uKit_pstack_Master_v6.md#L7855)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,875 | <code>234. Provider-specific Settings</code> ([`uKit_pstack_Master_v6.md:7875`](uKit_pstack_Master_v6.md#L7875)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,903 | <code>235. Configuration Resolver Pipeline</code> ([`uKit_pstack_Master_v6.md:7903`](uKit_pstack_Master_v6.md#L7903)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,923 | <code>236. Validation</code> ([`uKit_pstack_Master_v6.md:7923`](uKit_pstack_Master_v6.md#L7923)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,940 | <code>237. Unknown Key Policy</code> ([`uKit_pstack_Master_v6.md:7940`](uKit_pstack_Master_v6.md#L7940)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,962 | <code>238. Config Explainability</code> ([`uKit_pstack_Master_v6.md:7962`](uKit_pstack_Master_v6.md#L7962)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 7,980 | <code>239. Conflict Explainability</code> ([`uKit_pstack_Master_v6.md:7980`](uKit_pstack_Master_v6.md#L7980)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,002 | <code>240. Suggested Core APIs</code> ([`uKit_pstack_Master_v6.md:8002`](uKit_pstack_Master_v6.md#L8002)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,020 | <code>241. Suggested Internal Types</code> ([`uKit_pstack_Master_v6.md:8020`](uKit_pstack_Master_v6.md#L8020)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,037 | <code>242. Resolved Value Type</code> ([`uKit_pstack_Master_v6.md:8037`](uKit_pstack_Master_v6.md#L8037)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,054 | <code>243. Do Not Flatten Too Early</code> ([`uKit_pstack_Master_v6.md:8054`](uKit_pstack_Master_v6.md#L8054)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,085 | <code>244. Config as Data, not Prompt</code> ([`uKit_pstack_Master_v6.md:8085`](uKit_pstack_Master_v6.md#L8085)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,107 | <code>245. Context Compiler Integration</code> ([`uKit_pstack_Master_v6.md:8107`](uKit_pstack_Master_v6.md#L8107)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,130 | <code>246. Cache Strategy</code> ([`uKit_pstack_Master_v6.md:8130`](uKit_pstack_Master_v6.md#L8130)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,146 | <code>247. File Watcher</code> ([`uKit_pstack_Master_v6.md:8146`](uKit_pstack_Master_v6.md#L8146)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,163 | <code>248. CI Behavior</code> ([`uKit_pstack_Master_v6.md:8163`](uKit_pstack_Master_v6.md#L8163)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,181 | <code>249. Container Behavior</code> ([`uKit_pstack_Master_v6.md:8181`](uKit_pstack_Master_v6.md#L8181)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,195 | <code>250. Remote Development</code> ([`uKit_pstack_Master_v6.md:8195`](uKit_pstack_Master_v6.md#L8195)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,219 | <code>251. Read-only Project</code> ([`uKit_pstack_Master_v6.md:8219`](uKit_pstack_Master_v6.md#L8219)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,236 | <code>252. Runtime State Location</code> ([`uKit_pstack_Master_v6.md:8236`](uKit_pstack_Master_v6.md#L8236)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,256 | <code>253. Recommendation for Runtime State</code> ([`uKit_pstack_Master_v6.md:8256`](uKit_pstack_Master_v6.md#L8256)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,283 | <code>254. Recommendation for P0</code> ([`uKit_pstack_Master_v6.md:8283`](uKit_pstack_Master_v6.md#L8283)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,305 | <code>255. Migration from Current uKit</code> ([`uKit_pstack_Master_v6.md:8305`](uKit_pstack_Master_v6.md#L8305)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,323 | <code>256. Migration Categories</code> ([`uKit_pstack_Master_v6.md:8323`](uKit_pstack_Master_v6.md#L8323)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,338 | <code>257. Scope Migration Example</code> ([`uKit_pstack_Master_v6.md:8338`](uKit_pstack_Master_v6.md#L8338)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,366 | <code>258. Backward Compatibility Layer</code> ([`uKit_pstack_Master_v6.md:8366`](uKit_pstack_Master_v6.md#L8366)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,383 | <code>259. `ukit migrate`</code> ([`uKit_pstack_Master_v6.md:8383`](uKit_pstack_Master_v6.md#L8383)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,404 | <code>260. Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8404`](uKit_pstack_Master_v6.md#L8404)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,424 | <code>261. Another Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8424`](uKit_pstack_Master_v6.md#L8424)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,432 | <code>262. Another Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8432`](uKit_pstack_Master_v6.md#L8432)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,440 | <code>263. Another Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8440`](uKit_pstack_Master_v6.md#L8440)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,448 | <code>264. Another Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8448`](uKit_pstack_Master_v6.md#L8448)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,456 | <code>265. Another Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8456`](uKit_pstack_Master_v6.md#L8456)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,464 | <code>266. Another Architecture Invariant</code> ([`uKit_pstack_Master_v6.md:8464`](uKit_pstack_Master_v6.md#L8464)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,474 | <code>267. Scope-aware Learning</code> ([`uKit_pstack_Master_v6.md:8474`](uKit_pstack_Master_v6.md#L8474)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,492 | <code>268. Scope-aware Dynamic Playbook</code> ([`uKit_pstack_Master_v6.md:8492`](uKit_pstack_Master_v6.md#L8492)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,511 | <code>269. Scope-aware Principle Learning</code> ([`uKit_pstack_Master_v6.md:8511`](uKit_pstack_Master_v6.md#L8511)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,532 | <code>270. Scope-aware Skill Learning</code> ([`uKit_pstack_Master_v6.md:8532`](uKit_pstack_Master_v6.md#L8532)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,547 | <code>271. Project Tool Promotion</code> ([`uKit_pstack_Master_v6.md:8547`](uKit_pstack_Master_v6.md#L8547)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,563 | <code>272. Cross-project Pattern Mining</code> ([`uKit_pstack_Master_v6.md:8563`](uKit_pstack_Master_v6.md#L8563)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,579 | <code>273. Avoiding False User Learning</code> ([`uKit_pstack_Master_v6.md:8579`](uKit_pstack_Master_v6.md#L8579)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,597 | <code>274. Explicit User Statement Has Higher Weight</code> ([`uKit_pstack_Master_v6.md:8597`](uKit_pstack_Master_v6.md#L8597)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,611 | <code>275. Explicit Project Statement Has Higher Weight</code> ([`uKit_pstack_Master_v6.md:8611`](uKit_pstack_Master_v6.md#L8611)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,623 | <code>276. Local Override UX</code> ([`uKit_pstack_Master_v6.md:8623`](uKit_pstack_Master_v6.md#L8623)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,635 | <code>277. Config Files Should Stay Small</code> ([`uKit_pstack_Master_v6.md:8635`](uKit_pstack_Master_v6.md#L8635)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,651 | <code>278. Schema Registry</code> ([`uKit_pstack_Master_v6.md:8651`](uKit_pstack_Master_v6.md#L8651)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,669 | <code>279. Human Editing</code> ([`uKit_pstack_Master_v6.md:8669`](uKit_pstack_Master_v6.md#L8669)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,684 | <code>280. Machine-generated Sections</code> ([`uKit_pstack_Master_v6.md:8684`](uKit_pstack_Master_v6.md#L8684)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,698 | <code>281. Recommended Separation</code> ([`uKit_pstack_Master_v6.md:8698`](uKit_pstack_Master_v6.md#L8698)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,718 | <code>282. Promotion Should Create Reviewable Diff</code> ([`uKit_pstack_Master_v6.md:8718`](uKit_pstack_Master_v6.md#L8718)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,737 | <code>283. Rollback</code> ([`uKit_pstack_Master_v6.md:8737`](uKit_pstack_Master_v6.md#L8737)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,752 | <code>284. Project `.ukit` and Git</code> ([`uKit_pstack_Master_v6.md:8752`](uKit_pstack_Master_v6.md#L8752)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,769 | <code>285. User `.ukit` History</code> ([`uKit_pstack_Master_v6.md:8769`](uKit_pstack_Master_v6.md#L8769)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,785 | <code>286. Recommended P0 Scope System</code> ([`uKit_pstack_Master_v6.md:8785`](uKit_pstack_Master_v6.md#L8785)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,804 | <code>287. Recommended P1 Scope System</code> ([`uKit_pstack_Master_v6.md:8804`](uKit_pstack_Master_v6.md#L8804)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,820 | <code>288. Recommended P2 Scope System</code> ([`uKit_pstack_Master_v6.md:8820`](uKit_pstack_Master_v6.md#L8820)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,835 | <code>289. Recommended P3 Scope System</code> ([`uKit_pstack_Master_v6.md:8835`](uKit_pstack_Master_v6.md#L8835)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,849 | <code>290. Possible Future Organization Scope</code> ([`uKit_pstack_Master_v6.md:8849`](uKit_pstack_Master_v6.md#L8849)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,873 | <code>291. Scope Resolver Should Be Generic</code> ([`uKit_pstack_Master_v6.md:8873`](uKit_pstack_Master_v6.md#L8873)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,901 | <code>292. Scope and Precedence Are Different Concepts</code> ([`uKit_pstack_Master_v6.md:8901`](uKit_pstack_Master_v6.md#L8901)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,919 | <code>293. Example Final Resolution Model</code> ([`uKit_pstack_Master_v6.md:8919`](uKit_pstack_Master_v6.md#L8919)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,953 | <code>294. Interaction with Playbook Engine</code> ([`uKit_pstack_Master_v6.md:8953`](uKit_pstack_Master_v6.md#L8953)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 8,987 | <code>295. Interaction with Principle Engine</code> ([`uKit_pstack_Master_v6.md:8987`](uKit_pstack_Master_v6.md#L8987)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,003 | <code>296. Interaction with Skills</code> ([`uKit_pstack_Master_v6.md:9003`](uKit_pstack_Master_v6.md#L9003)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,023 | <code>297. Interaction with Learning Engine</code> ([`uKit_pstack_Master_v6.md:9023`](uKit_pstack_Master_v6.md#L9023)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,037 | <code>298. Interaction with Model Router</code> ([`uKit_pstack_Master_v6.md:9037`](uKit_pstack_Master_v6.md#L9037)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,051 | <code>299. Interaction with Session Continuity</code> ([`uKit_pstack_Master_v6.md:9051`](uKit_pstack_Master_v6.md#L9051)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,067 | <code>300. Resolved Config Hash</code> ([`uKit_pstack_Master_v6.md:9067`](uKit_pstack_Master_v6.md#L9067)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,083 | <code>301. Example Session State</code> ([`uKit_pstack_Master_v6.md:9083`](uKit_pstack_Master_v6.md#L9083)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,104 | <code>302. `ukit status`</code> ([`uKit_pstack_Master_v6.md:9104`](uKit_pstack_Master_v6.md#L9104)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,125 | <code>303. `ukit config sources`</code> ([`uKit_pstack_Master_v6.md:9125`](uKit_pstack_Master_v6.md#L9125)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,145 | <code>304. `ukit config resolved`</code> ([`uKit_pstack_Master_v6.md:9145`](uKit_pstack_Master_v6.md#L9145)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,159 | <code>305. `ukit learning status`</code> ([`uKit_pstack_Master_v6.md:9159`](uKit_pstack_Master_v6.md#L9159)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,178 | <code>306. `ukit explain learning <candidate>`</code> ([`uKit_pstack_Master_v6.md:9178`](uKit_pstack_Master_v6.md#L9178)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,191 | <code>307. AI-facing Context Contract</code> ([`uKit_pstack_Master_v6.md:9191`](uKit_pstack_Master_v6.md#L9191)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,217 | <code>308. Context Budget</code> ([`uKit_pstack_Master_v6.md:9217`](uKit_pstack_Master_v6.md#L9217)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,236 | <code>309. Scope Data Ranking by Relevance</code> ([`uKit_pstack_Master_v6.md:9236`](uKit_pstack_Master_v6.md#L9236)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,251 | <code>310. User-Level `.ukit` as Product Boundary</code> ([`uKit_pstack_Master_v6.md:9251`](uKit_pstack_Master_v6.md#L9251)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,274 | <code>311. Project-Level `.ukit` as Engineering Contract</code> ([`uKit_pstack_Master_v6.md:9274`](uKit_pstack_Master_v6.md#L9274)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,298 | <code>312. Machine Scope as Execution Reality</code> ([`uKit_pstack_Master_v6.md:9298`](uKit_pstack_Master_v6.md#L9298)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,316 | <code>313. Session Scope as Temporary Intent</code> ([`uKit_pstack_Master_v6.md:9316`](uKit_pstack_Master_v6.md#L9316)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,334 | <code>314. Final Scope Thesis</code> ([`uKit_pstack_Master_v6.md:9334`](uKit_pstack_Master_v6.md#L9334)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,359 | <code>315. Final Storage Thesis</code> ([`uKit_pstack_Master_v6.md:9359`](uKit_pstack_Master_v6.md#L9359)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,379 | <code>316. Final Precedence Thesis</code> ([`uKit_pstack_Master_v6.md:9379`](uKit_pstack_Master_v6.md#L9379)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,405 | <code>317. Final Learning Thesis</code> ([`uKit_pstack_Master_v6.md:9405`](uKit_pstack_Master_v6.md#L9405)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,430 | <code>318. Final Architectural Invariant</code> ([`uKit_pstack_Master_v6.md:9430`](uKit_pstack_Master_v6.md#L9430)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,456 | <code>319. Recommended subsystem name</code> ([`uKit_pstack_Master_v6.md:9456`](uKit_pstack_Master_v6.md#L9456)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,497 | <code>320. Updated Core Architecture</code> ([`uKit_pstack_Master_v6.md:9497`](uKit_pstack_Master_v6.md#L9497)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,532 | <code>321. Updated Implementation Order</code> ([`uKit_pstack_Master_v6.md:9532`](uKit_pstack_Master_v6.md#L9532)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,580 | <code>322. "Do Not Do" for Scope System</code> ([`uKit_pstack_Master_v6.md:9580`](uKit_pstack_Master_v6.md#L9580)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,602 | <code>323. AI Implementation Guidance</code> ([`uKit_pstack_Master_v6.md:9602`](uKit_pstack_Master_v6.md#L9602)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |
| 9,624 | <code>324. Discussion Status</code> ([`uKit_pstack_Master_v6.md:9624`](uKit_pstack_Master_v6.md#L9624)) | Scope/storage proposals; adopt only proven deltas | M04; broad user-home hierarchy deferred |

### IV — Four-core model and subagent routing

| Line | Section | Coverage disposition | Detailed destination |
|---:|---|---|---|
| 9,663 | <code>PART IV — Four-Core Model Architecture & Flexible Subagent Routing</code> ([`uKit_pstack_Master_v6.md:9663`](uKit_pstack_Master_v6.md#L9663)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,684 | <code>325. Core Thesis — Four Models Are Enough</code> ([`uKit_pstack_Master_v6.md:9684`](uKit_pstack_Master_v6.md#L9684)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,744 | <code>326. Model Role vs Agent Role</code> ([`uKit_pstack_Master_v6.md:9744`](uKit_pstack_Master_v6.md#L9744)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,784 | <code>327. Four Core Roles</code> ([`uKit_pstack_Master_v6.md:9784`](uKit_pstack_Master_v6.md#L9784)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,877 | <code>328. OMP Mapping</code> ([`uKit_pstack_Master_v6.md:9877`](uKit_pstack_Master_v6.md#L9877)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,900 | <code>329. Claude Code Mapping</code> ([`uKit_pstack_Master_v6.md:9900`](uKit_pstack_Master_v6.md#L9900)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,923 | <code>330. Codex Mapping</code> ([`uKit_pstack_Master_v6.md:9923`](uKit_pstack_Master_v6.md#L9923)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,945 | <code>331. Single-Model Provider Fallback</code> ([`uKit_pstack_Master_v6.md:9945`](uKit_pstack_Master_v6.md#L9945)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 9,977 | <code>332. Do Not Branch Workflow on Vendor Name</code> ([`uKit_pstack_Master_v6.md:9977`](uKit_pstack_Master_v6.md#L9977)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,000 | <code>333. Default Routing Rule</code> ([`uKit_pstack_Master_v6.md:10000`](uKit_pstack_Master_v6.md#L10000)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,022 | <code>334. Subagents Can Be Many, Models Stay Four</code> ([`uKit_pstack_Master_v6.md:10022`](uKit_pstack_Master_v6.md#L10022)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,051 | <code>335. Parallelism Is Orthogonal to Model Tier</code> ([`uKit_pstack_Master_v6.md:10051`](uKit_pstack_Master_v6.md#L10051)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,086 | <code>336. Suggested Agent Role → Tier Defaults</code> ([`uKit_pstack_Master_v6.md:10086`](uKit_pstack_Master_v6.md#L10086)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,115 | <code>337. Escalation Instead of Overusing Smart</code> ([`uKit_pstack_Master_v6.md:10115`](uKit_pstack_Master_v6.md#L10115)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,145 | <code>338. Escalation Triggers</code> ([`uKit_pstack_Master_v6.md:10145`](uKit_pstack_Master_v6.md#L10145)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,163 | <code>339. Escalation State</code> ([`uKit_pstack_Master_v6.md:10163`](uKit_pstack_Master_v6.md#L10163)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,178 | <code>340. Demotion After Hard Reasoning</code> ([`uKit_pstack_Master_v6.md:10178`](uKit_pstack_Master_v6.md#L10178)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,212 | <code>341. Smart as Scarce Resource</code> ([`uKit_pstack_Master_v6.md:10212`](uKit_pstack_Master_v6.md#L10212)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,235 | <code>342. Lite as Multiplication Tier</code> ([`uKit_pstack_Master_v6.md:10235`](uKit_pstack_Master_v6.md#L10235)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,260 | <code>343. Scout Pattern</code> ([`uKit_pstack_Master_v6.md:10260`](uKit_pstack_Master_v6.md#L10260)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,287 | <code>344. Scout Output Contract</code> ([`uKit_pstack_Master_v6.md:10287`](uKit_pstack_Master_v6.md#L10287)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,316 | <code>345. Code Worker Pattern</code> ([`uKit_pstack_Master_v6.md:10316`](uKit_pstack_Master_v6.md#L10316)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,338 | <code>346. Smart Judge Pattern</code> ([`uKit_pstack_Master_v6.md:10338`](uKit_pstack_Master_v6.md#L10338)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,362 | <code>347. Smart Architect + Code Implementer</code> ([`uKit_pstack_Master_v6.md:10362`](uKit_pstack_Master_v6.md#L10362)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,381 | <code>348. Vision as Sidecar</code> ([`uKit_pstack_Master_v6.md:10381`](uKit_pstack_Master_v6.md#L10381)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,405 | <code>349. Vision + Code Handoff</code> ([`uKit_pstack_Master_v6.md:10405`](uKit_pstack_Master_v6.md#L10405)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,420 | <code>350. Vision + Smart Combination</code> ([`uKit_pstack_Master_v6.md:10420`](uKit_pstack_Master_v6.md#L10420)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,436 | <code>351. Dynamic Role Assignment</code> ([`uKit_pstack_Master_v6.md:10436`](uKit_pstack_Master_v6.md#L10436)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,451 | <code>352. Preferred vs Required Tier</code> ([`uKit_pstack_Master_v6.md:10451`](uKit_pstack_Master_v6.md#L10451)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,478 | <code>353. Capability First, Tier Second</code> ([`uKit_pstack_Master_v6.md:10478`](uKit_pstack_Master_v6.md#L10478)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,501 | <code>354. Routing Policy Inputs</code> ([`uKit_pstack_Master_v6.md:10501`](uKit_pstack_Master_v6.md#L10501)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,525 | <code>355. Complexity Score</code> ([`uKit_pstack_Master_v6.md:10525`](uKit_pstack_Master_v6.md#L10525)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,549 | <code>356. Risk Score</code> ([`uKit_pstack_Master_v6.md:10549`](uKit_pstack_Master_v6.md#L10549)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,571 | <code>357. Two-Dimensional Routing</code> ([`uKit_pstack_Master_v6.md:10571`](uKit_pstack_Master_v6.md#L10571)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,599 | <code>358. Failure-Based Escalation</code> ([`uKit_pstack_Master_v6.md:10599`](uKit_pstack_Master_v6.md#L10599)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,620 | <code>359. Oscillation Detection</code> ([`uKit_pstack_Master_v6.md:10620`](uKit_pstack_Master_v6.md#L10620)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,642 | <code>360. Evidence-Based Escalation</code> ([`uKit_pstack_Master_v6.md:10642`](uKit_pstack_Master_v6.md#L10642)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,661 | <code>361. Smart Review Trigger</code> ([`uKit_pstack_Master_v6.md:10661`](uKit_pstack_Master_v6.md#L10661)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,677 | <code>362. Smart Review Does Not Mean Smart Reimplementation</code> ([`uKit_pstack_Master_v6.md:10677`](uKit_pstack_Master_v6.md#L10677)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,693 | <code>363. Budget-Aware Routing</code> ([`uKit_pstack_Master_v6.md:10693`](uKit_pstack_Master_v6.md#L10693)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,724 | <code>364. Latency-Aware Routing</code> ([`uKit_pstack_Master_v6.md:10724`](uKit_pstack_Master_v6.md#L10724)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,742 | <code>365. User Preference Routing</code> ([`uKit_pstack_Master_v6.md:10742`](uKit_pstack_Master_v6.md#L10742)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,757 | <code>366. Project Routing Constraints</code> ([`uKit_pstack_Master_v6.md:10757`](uKit_pstack_Master_v6.md#L10757)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,771 | <code>367. Playbook-Level Routing Hints</code> ([`uKit_pstack_Master_v6.md:10771`](uKit_pstack_Master_v6.md#L10771)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,799 | <code>368. Building Block Routing Hints</code> ([`uKit_pstack_Master_v6.md:10799`](uKit_pstack_Master_v6.md#L10799)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,814 | <code>369. Runtime Override</code> ([`uKit_pstack_Master_v6.md:10814`](uKit_pstack_Master_v6.md#L10814)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,834 | <code>370. Tier Fallback Chain</code> ([`uKit_pstack_Master_v6.md:10834`](uKit_pstack_Master_v6.md#L10834)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,863 | <code>371. Tier Upgrade Chain</code> ([`uKit_pstack_Master_v6.md:10863`](uKit_pstack_Master_v6.md#L10863)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,887 | <code>372. Vision Is Not Tier 4 in Intelligence</code> ([`uKit_pstack_Master_v6.md:10887`](uKit_pstack_Master_v6.md#L10887)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,905 | <code>373. Vision Reasoning Strength</code> ([`uKit_pstack_Master_v6.md:10905`](uKit_pstack_Master_v6.md#L10905)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,926 | <code>374. Keep Public API Small</code> ([`uKit_pstack_Master_v6.md:10926`](uKit_pstack_Master_v6.md#L10926)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,942 | <code>375. Internal Agent Roles Can Grow Freely</code> ([`uKit_pstack_Master_v6.md:10942`](uKit_pstack_Master_v6.md#L10942)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,962 | <code>376. Agent Role Registry</code> ([`uKit_pstack_Master_v6.md:10962`](uKit_pstack_Master_v6.md#L10962)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 10,987 | <code>377. Role Registry Should Be Overrideable</code> ([`uKit_pstack_Master_v6.md:10987`](uKit_pstack_Master_v6.md#L10987)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,007 | <code>378. Subagent Spawn Policy</code> ([`uKit_pstack_Master_v6.md:11007`](uKit_pstack_Master_v6.md#L11007)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,029 | <code>379. Avoid Subagent Explosion</code> ([`uKit_pstack_Master_v6.md:11029`](uKit_pstack_Master_v6.md#L11029)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,050 | <code>380. Parallel Lite Scouts</code> ([`uKit_pstack_Master_v6.md:11050`](uKit_pstack_Master_v6.md#L11050)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,075 | <code>381. Parallel Code Workers</code> ([`uKit_pstack_Master_v6.md:11075`](uKit_pstack_Master_v6.md#L11075)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,102 | <code>382. Shared-State Guard</code> ([`uKit_pstack_Master_v6.md:11102`](uKit_pstack_Master_v6.md#L11102)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,122 | <code>383. Smart Bottleneck Avoidance</code> ([`uKit_pstack_Master_v6.md:11122`](uKit_pstack_Master_v6.md#L11122)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,138 | <code>384. Review Ladder</code> ([`uKit_pstack_Master_v6.md:11138`](uKit_pstack_Master_v6.md#L11138)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,154 | <code>385. Judge Ladder</code> ([`uKit_pstack_Master_v6.md:11154`](uKit_pstack_Master_v6.md#L11154)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,171 | <code>386. Dynamic Playbook Model Routing</code> ([`uKit_pstack_Master_v6.md:11171`](uKit_pstack_Master_v6.md#L11171)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,187 | <code>387. Playbook Compilation Should Include Routing Hints</code> ([`uKit_pstack_Master_v6.md:11187`](uKit_pstack_Master_v6.md#L11187)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,201 | <code>388. Routing Decisions Should Be Logged</code> ([`uKit_pstack_Master_v6.md:11201`](uKit_pstack_Master_v6.md#L11201)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,216 | <code>389. Routing Evaluation</code> ([`uKit_pstack_Master_v6.md:11216`](uKit_pstack_Master_v6.md#L11216)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,235 | <code>390. Learn Routing Preferences from History</code> ([`uKit_pstack_Master_v6.md:11235`](uKit_pstack_Master_v6.md#L11235)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,251 | <code>391. User-Specific Routing Overlay</code> ([`uKit_pstack_Master_v6.md:11251`](uKit_pstack_Master_v6.md#L11251)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,267 | <code>392. Project-Specific Routing Overlay</code> ([`uKit_pstack_Master_v6.md:11267`](uKit_pstack_Master_v6.md#L11267)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,284 | <code>393. Cost Ceiling</code> ([`uKit_pstack_Master_v6.md:11284`](uKit_pstack_Master_v6.md#L11284)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,298 | <code>394. Concurrency Limits by Tier</code> ([`uKit_pstack_Master_v6.md:11298`](uKit_pstack_Master_v6.md#L11298)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,314 | <code>395. Queueing Smart Tasks</code> ([`uKit_pstack_Master_v6.md:11314`](uKit_pstack_Master_v6.md#L11314)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,326 | <code>396. Tier-Aware Context Allocation</code> ([`uKit_pstack_Master_v6.md:11326`](uKit_pstack_Master_v6.md#L11326)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,348 | <code>397. Context Compiler by Role</code> ([`uKit_pstack_Master_v6.md:11348`](uKit_pstack_Master_v6.md#L11348)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,386 | <code>398. Avoid Sending Full Repo Context to Smart</code> ([`uKit_pstack_Master_v6.md:11386`](uKit_pstack_Master_v6.md#L11386)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,400 | <code>399. Lite as Context Preparation Layer</code> ([`uKit_pstack_Master_v6.md:11400`](uKit_pstack_Master_v6.md#L11400)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,417 | <code>400. Smart as Decision Compression Layer</code> ([`uKit_pstack_Master_v6.md:11417`](uKit_pstack_Master_v6.md#L11417)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,434 | <code>401. Decision Artifact Pattern</code> ([`uKit_pstack_Master_v6.md:11434`](uKit_pstack_Master_v6.md#L11434)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,453 | <code>402. Smart Review Artifact</code> ([`uKit_pstack_Master_v6.md:11453`](uKit_pstack_Master_v6.md#L11453)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,474 | <code>403. Lite Reviewer for Mechanical Checks</code> ([`uKit_pstack_Master_v6.md:11474`](uKit_pstack_Master_v6.md#L11474)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,489 | <code>404. Code Reviewer for Standard Engineering Review</code> ([`uKit_pstack_Master_v6.md:11489`](uKit_pstack_Master_v6.md#L11489)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,503 | <code>405. Vision Verification Loop</code> ([`uKit_pstack_Master_v6.md:11503`](uKit_pstack_Master_v6.md#L11503)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,519 | <code>406. Visual Diff as Evidence</code> ([`uKit_pstack_Master_v6.md:11519`](uKit_pstack_Master_v6.md#L11519)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,532 | <code>407. No Fifth "Reasoning Vision" Tier Yet</code> ([`uKit_pstack_Master_v6.md:11532`](uKit_pstack_Master_v6.md#L11532)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,551 | <code>408. Four-Core Architecture Is Public Contract</code> ([`uKit_pstack_Master_v6.md:11551`](uKit_pstack_Master_v6.md#L11551)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,570 | <code>409. Provider Swapping</code> ([`uKit_pstack_Master_v6.md:11570`](uKit_pstack_Master_v6.md#L11570)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,594 | <code>410. Engine Swapping</code> ([`uKit_pstack_Master_v6.md:11594`](uKit_pstack_Master_v6.md#L11594)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,608 | <code>411. Main Agent Tier</code> ([`uKit_pstack_Master_v6.md:11608`](uKit_pstack_Master_v6.md#L11608)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,622 | <code>412. Main Agent as Orchestrator</code> ([`uKit_pstack_Master_v6.md:11622`](uKit_pstack_Master_v6.md#L11622)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,637 | <code>413. Orchestrator Tier</code> ([`uKit_pstack_Master_v6.md:11637`](uKit_pstack_Master_v6.md#L11637)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,655 | <code>414. Planner Tier</code> ([`uKit_pstack_Master_v6.md:11655`](uKit_pstack_Master_v6.md#L11655)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,668 | <code>415. Reviewer Tier</code> ([`uKit_pstack_Master_v6.md:11668`](uKit_pstack_Master_v6.md#L11668)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,682 | <code>416. Research Tier</code> ([`uKit_pstack_Master_v6.md:11682`](uKit_pstack_Master_v6.md#L11682)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,697 | <code>417. Writer Tier</code> ([`uKit_pstack_Master_v6.md:11697`](uKit_pstack_Master_v6.md#L11697)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,710 | <code>418. Test Tier</code> ([`uKit_pstack_Master_v6.md:11710`](uKit_pstack_Master_v6.md#L11710)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,723 | <code>419. Security Tier</code> ([`uKit_pstack_Master_v6.md:11723`](uKit_pstack_Master_v6.md#L11723)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,738 | <code>420. Performance Tier</code> ([`uKit_pstack_Master_v6.md:11738`](uKit_pstack_Master_v6.md#L11738)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,751 | <code>421. Model Independence as Architectural Guardrail</code> ([`uKit_pstack_Master_v6.md:11751`](uKit_pstack_Master_v6.md#L11751)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,770 | <code>422. Four-Core Configuration Example</code> ([`uKit_pstack_Master_v6.md:11770`](uKit_pstack_Master_v6.md#L11770)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,791 | <code>423. OMP Example</code> ([`uKit_pstack_Master_v6.md:11791`](uKit_pstack_Master_v6.md#L11791)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,805 | <code>424. Tier Availability</code> ([`uKit_pstack_Master_v6.md:11805`](uKit_pstack_Master_v6.md#L11805)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,819 | <code>425. Degraded Mode</code> ([`uKit_pstack_Master_v6.md:11819`](uKit_pstack_Master_v6.md#L11819)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,841 | <code>426. Missing Vision</code> ([`uKit_pstack_Master_v6.md:11841`](uKit_pstack_Master_v6.md#L11841)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,861 | <code>427. Tier Health Check</code> ([`uKit_pstack_Master_v6.md:11861`](uKit_pstack_Master_v6.md#L11861)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,876 | <code>428. Routing Debug View</code> ([`uKit_pstack_Master_v6.md:11876`](uKit_pstack_Master_v6.md#L11876)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,907 | <code>429. Routing Trace</code> ([`uKit_pstack_Master_v6.md:11907`](uKit_pstack_Master_v6.md#L11907)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,924 | <code>430. Learn Without Tier Explosion</code> ([`uKit_pstack_Master_v6.md:11924`](uKit_pstack_Master_v6.md#L11924)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,947 | <code>431. Candidate Routing Rule Example</code> ([`uKit_pstack_Master_v6.md:11947`](uKit_pstack_Master_v6.md#L11947)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,966 | <code>432. Another Routing Candidate</code> ([`uKit_pstack_Master_v6.md:11966`](uKit_pstack_Master_v6.md#L11966)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,979 | <code>433. User Routing Candidate</code> ([`uKit_pstack_Master_v6.md:11979`](uKit_pstack_Master_v6.md#L11979)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 11,992 | <code>434. Subagent Reuse</code> ([`uKit_pstack_Master_v6.md:11992`](uKit_pstack_Master_v6.md#L11992)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,013 | <code>435. Subagent Lifetime</code> ([`uKit_pstack_Master_v6.md:12013`](uKit_pstack_Master_v6.md#L12013)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,035 | <code>436. Subagent Memory</code> ([`uKit_pstack_Master_v6.md:12035`](uKit_pstack_Master_v6.md#L12035)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,049 | <code>437. Subagent Output Normalization</code> ([`uKit_pstack_Master_v6.md:12049`](uKit_pstack_Master_v6.md#L12049)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,057 | <code>438. Agent Result Schema</code> ([`uKit_pstack_Master_v6.md:12057`](uKit_pstack_Master_v6.md#L12057)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,082 | <code>439. Model Tier Should Not Own State</code> ([`uKit_pstack_Master_v6.md:12082`](uKit_pstack_Master_v6.md#L12082)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,096 | <code>440. Routing Should Be Replayable</code> ([`uKit_pstack_Master_v6.md:12096`](uKit_pstack_Master_v6.md#L12096)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,112 | <code>441. Recommended Routing Engine Name</code> ([`uKit_pstack_Master_v6.md:12112`](uKit_pstack_Master_v6.md#L12112)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,139 | <code>442. Updated Architecture with Four-Core Model System</code> ([`uKit_pstack_Master_v6.md:12139`](uKit_pstack_Master_v6.md#L12139)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,171 | <code>443. Main Routing Invariant</code> ([`uKit_pstack_Master_v6.md:12171`](uKit_pstack_Master_v6.md#L12171)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,196 | <code>444. Recommended P0 for Model Role Router</code> ([`uKit_pstack_Master_v6.md:12196`](uKit_pstack_Master_v6.md#L12196)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,215 | <code>445. Recommended P1</code> ([`uKit_pstack_Master_v6.md:12215`](uKit_pstack_Master_v6.md#L12215)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,230 | <code>446. Recommended P2</code> ([`uKit_pstack_Master_v6.md:12230`](uKit_pstack_Master_v6.md#L12230)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,244 | <code>447. Do Not Do</code> ([`uKit_pstack_Master_v6.md:12244`](uKit_pstack_Master_v6.md#L12244)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,261 | <code>448. Final Four-Core Thesis</code> ([`uKit_pstack_Master_v6.md:12261`](uKit_pstack_Master_v6.md#L12261)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,293 | <code>449. Final Subagent Thesis</code> ([`uKit_pstack_Master_v6.md:12293`](uKit_pstack_Master_v6.md#L12293)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |
| 12,311 | <code>450. Discussion Status — Four-Core Model Architecture</code> ([`uKit_pstack_Master_v6.md:12311`](uKit_pstack_Master_v6.md#L12311)) | Model/subagent research and routing inputs | M01/M05; panels remain M06 |

### V — Skills and design automation

| Line | Section | Coverage disposition | Detailed destination |
|---:|---|---|---|
| 12,358 | <code>PART V — Skill Architecture, Design Automation & pstack Skill Adoption</code> ([`uKit_pstack_Master_v6.md:12358`](uKit_pstack_Master_v6.md#L12358)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,371 | <code>451. More Skills Is Not Automatically Better</code> ([`uKit_pstack_Master_v6.md:12371`](uKit_pstack_Master_v6.md#L12371)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,419 | <code>452. Skill Is Not the Same as Playbook / Principle / Building Block</code> ([`uKit_pstack_Master_v6.md:12419`](uKit_pstack_Master_v6.md#L12419)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,457 | <code>453. Skill Uniqueness Test</code> ([`uKit_pstack_Master_v6.md:12457`](uKit_pstack_Master_v6.md#L12457)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,482 | <code>454. Skill Router Is Mandatory</code> ([`uKit_pstack_Master_v6.md:12482`](uKit_pstack_Master_v6.md#L12482)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,519 | <code>455. Skill Metadata Index</code> ([`uKit_pstack_Master_v6.md:12519`](uKit_pstack_Master_v6.md#L12519)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,551 | <code>456. Active Skill Budget</code> ([`uKit_pstack_Master_v6.md:12551`](uKit_pstack_Master_v6.md#L12551)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,570 | <code>457. pstack Skill Inventory — Research URLs</code> ([`uKit_pstack_Master_v6.md:12570`](uKit_pstack_Master_v6.md#L12570)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,637 | <code>458. Recommended uKit Core Coding Skill Pack v1</code> ([`uKit_pstack_Master_v6.md:12637`](uKit_pstack_Master_v6.md#L12637)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,670 | <code>459. `understand-code`</code> ([`uKit_pstack_Master_v6.md:12670`](uKit_pstack_Master_v6.md#L12670)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,705 | <code>460. Understand Before Modify Gate</code> ([`uKit_pstack_Master_v6.md:12705`](uKit_pstack_Master_v6.md#L12705)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,728 | <code>461. `trace-rationale`</code> ([`uKit_pstack_Master_v6.md:12728`](uKit_pstack_Master_v6.md#L12728)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,764 | <code>462. `understand-code` vs `trace-rationale`</code> ([`uKit_pstack_Master_v6.md:12764`](uKit_pstack_Master_v6.md#L12764)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,782 | <code>463. `blast-radius`</code> ([`uKit_pstack_Master_v6.md:12782`](uKit_pstack_Master_v6.md#L12782)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,814 | <code>464. Blast Radius Auto-trigger</code> ([`uKit_pstack_Master_v6.md:12814`](uKit_pstack_Master_v6.md#L12814)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,834 | <code>465. `architect`</code> ([`uKit_pstack_Master_v6.md:12834`](uKit_pstack_Master_v6.md#L12834)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,861 | <code>466. Architect Output Contract</code> ([`uKit_pstack_Master_v6.md:12861`](uKit_pstack_Master_v6.md#L12861)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,888 | <code>467. `tdd`</code> ([`uKit_pstack_Master_v6.md:12888`](uKit_pstack_Master_v6.md#L12888)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,910 | <code>468. `verify`</code> ([`uKit_pstack_Master_v6.md:12910`](uKit_pstack_Master_v6.md#L12910)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,934 | <code>469. `review`</code> ([`uKit_pstack_Master_v6.md:12934`](uKit_pstack_Master_v6.md#L12934)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,966 | <code>470. `recall-context`</code> ([`uKit_pstack_Master_v6.md:12966`](uKit_pstack_Master_v6.md#L12966)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 12,994 | <code>471. Skill Priority Recommendation</code> ([`uKit_pstack_Master_v6.md:12994`](uKit_pstack_Master_v6.md#L12994)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,044 | <code>472. Why `teach` Should Not Be Core</code> ([`uKit_pstack_Master_v6.md:13044`](uKit_pstack_Master_v6.md#L13044)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,068 | <code>473. Why `figure-it-out` Should Not Be Core Skill</code> ([`uKit_pstack_Master_v6.md:13068`](uKit_pstack_Master_v6.md#L13068)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,080 | <code>474. Why `show-me-your-work` Should Become Infrastructure</code> ([`uKit_pstack_Master_v6.md:13080`](uKit_pstack_Master_v6.md#L13080)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,101 | <code>475. Why `automate-me` Should Become Learning Engine</code> ([`uKit_pstack_Master_v6.md:13101`](uKit_pstack_Master_v6.md#L13101)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,123 | <code>476. Why `no-comments` Should Be Review Block</code> ([`uKit_pstack_Master_v6.md:13123`](uKit_pstack_Master_v6.md#L13123)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,131 | <code>477. Domain Skill Auto-detection</code> ([`uKit_pstack_Master_v6.md:13131`](uKit_pstack_Master_v6.md#L13131)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,160 | <code>478. No Combinatorial Skill Explosion</code> ([`uKit_pstack_Master_v6.md:13160`](uKit_pstack_Master_v6.md#L13160)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,185 | <code>479. Design Before Implementation — New uKit Design Flow</code> ([`uKit_pstack_Master_v6.md:13185`](uKit_pstack_Master_v6.md#L13185)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,224 | <code>480. Can One Model Challenge Itself?</code> ([`uKit_pstack_Master_v6.md:13224`](uKit_pstack_Master_v6.md#L13224)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,244 | <code>481. Single-Model Arena</code> ([`uKit_pstack_Master_v6.md:13244`](uKit_pstack_Master_v6.md#L13244)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,277 | <code>482. Avoid Fake Persona Diversity</code> ([`uKit_pstack_Master_v6.md:13277`](uKit_pstack_Master_v6.md#L13277)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,303 | <code>483. Multi-Pass Single-Model Challenge</code> ([`uKit_pstack_Master_v6.md:13303`](uKit_pstack_Master_v6.md#L13303)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,325 | <code>484. Blind Candidate Generation</code> ([`uKit_pstack_Master_v6.md:13325`](uKit_pstack_Master_v6.md#L13325)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,346 | <code>485. Candidate Diversity Instructions</code> ([`uKit_pstack_Master_v6.md:13346`](uKit_pstack_Master_v6.md#L13346)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,370 | <code>486. Arena With 4-Core Models</code> ([`uKit_pstack_Master_v6.md:13370`](uKit_pstack_Master_v6.md#L13370)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,407 | <code>487. When to Use Arena Automatically</code> ([`uKit_pstack_Master_v6.md:13407`](uKit_pstack_Master_v6.md#L13407)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,426 | <code>488. Design Signal Detector</code> ([`uKit_pstack_Master_v6.md:13426`](uKit_pstack_Master_v6.md#L13426)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,457 | <code>489. Design Rigor Levels</code> ([`uKit_pstack_Master_v6.md:13457`](uKit_pstack_Master_v6.md#L13457)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,473 | <code>490. D0 — No Design</code> ([`uKit_pstack_Master_v6.md:13473`](uKit_pstack_Master_v6.md#L13473)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,492 | <code>491. D1 — Quick Architect</code> ([`uKit_pstack_Master_v6.md:13492`](uKit_pstack_Master_v6.md#L13492)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,506 | <code>492. D2 — Architect + Challenge</code> ([`uKit_pstack_Master_v6.md:13506`](uKit_pstack_Master_v6.md#L13506)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,522 | <code>493. D3 — Arena + Judge</code> ([`uKit_pstack_Master_v6.md:13522`](uKit_pstack_Master_v6.md#L13522)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,538 | <code>494. D4 — Contested High-Risk Design</code> ([`uKit_pstack_Master_v6.md:13538`](uKit_pstack_Master_v6.md#L13538)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,557 | <code>495. `interrogate` Should Have Two Meanings Separated</code> ([`uKit_pstack_Master_v6.md:13557`](uKit_pstack_Master_v6.md#L13557)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,584 | <code>496. Challenge Assumptions Block</code> ([`uKit_pstack_Master_v6.md:13584`](uKit_pstack_Master_v6.md#L13584)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,601 | <code>497. Adversarial Review Skill</code> ([`uKit_pstack_Master_v6.md:13601`](uKit_pstack_Master_v6.md#L13601)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,619 | <code>498. `swarm` vs `arena` Automation</code> ([`uKit_pstack_Master_v6.md:13619`](uKit_pstack_Master_v6.md#L13619)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,649 | <code>499. Mixed Arena + Swarm</code> ([`uKit_pstack_Master_v6.md:13649`](uKit_pstack_Master_v6.md#L13649)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,672 | <code>500. Fully Automated Design Flow</code> ([`uKit_pstack_Master_v6.md:13672`](uKit_pstack_Master_v6.md#L13672)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,714 | <code>501. Design Flow Should Be Playbook-Aware</code> ([`uKit_pstack_Master_v6.md:13714`](uKit_pstack_Master_v6.md#L13714)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,736 | <code>502. Prompt Trend Detection</code> ([`uKit_pstack_Master_v6.md:13736`](uKit_pstack_Master_v6.md#L13736)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,767 | <code>503. Novelty Detector</code> ([`uKit_pstack_Master_v6.md:13767`](uKit_pstack_Master_v6.md#L13767)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,784 | <code>504. Existing Pattern Detector</code> ([`uKit_pstack_Master_v6.md:13784`](uKit_pstack_Master_v6.md#L13784)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,806 | <code>505. Design Confidence</code> ([`uKit_pstack_Master_v6.md:13806`](uKit_pstack_Master_v6.md#L13806)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,827 | <code>506. Design Contract Freeze</code> ([`uKit_pstack_Master_v6.md:13827`](uKit_pstack_Master_v6.md#L13827)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,853 | <code>507. Design Amendment</code> ([`uKit_pstack_Master_v6.md:13853`](uKit_pstack_Master_v6.md#L13853)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,879 | <code>508. Avoid Design Theater</code> ([`uKit_pstack_Master_v6.md:13879`](uKit_pstack_Master_v6.md#L13879)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,893 | <code>509. Cost-Aware Design Flow</code> ([`uKit_pstack_Master_v6.md:13893`](uKit_pstack_Master_v6.md#L13893)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,930 | <code>510. Same-Model Sequential Independence</code> ([`uKit_pstack_Master_v6.md:13930`](uKit_pstack_Master_v6.md#L13930)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,951 | <code>511. Same-Model Parallel Independence</code> ([`uKit_pstack_Master_v6.md:13951`](uKit_pstack_Master_v6.md#L13951)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,966 | <code>512. Candidate Count</code> ([`uKit_pstack_Master_v6.md:13966`](uKit_pstack_Master_v6.md#L13966)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 13,985 | <code>513. Judge Is Not Majority Vote</code> ([`uKit_pstack_Master_v6.md:13985`](uKit_pstack_Master_v6.md#L13985)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,003 | <code>514. Grafting Best Ideas</code> ([`uKit_pstack_Master_v6.md:14003`](uKit_pstack_Master_v6.md#L14003)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,019 | <code>515. Design Rubric</code> ([`uKit_pstack_Master_v6.md:14019`](uKit_pstack_Master_v6.md#L14019)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,041 | <code>516. Smart Judge Trigger</code> ([`uKit_pstack_Master_v6.md:14041`](uKit_pstack_Master_v6.md#L14041)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,063 | <code>517. Interrogate Can Reuse Same Model</code> ([`uKit_pstack_Master_v6.md:14063`](uKit_pstack_Master_v6.md#L14063)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,081 | <code>518. Reviewer Independence Rule</code> ([`uKit_pstack_Master_v6.md:14081`](uKit_pstack_Master_v6.md#L14081)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,091 | <code>519. Interrogate Output Contract</code> ([`uKit_pstack_Master_v6.md:14091`](uKit_pstack_Master_v6.md#L14091)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,115 | <code>520. Automatic Skill Chaining</code> ([`uKit_pstack_Master_v6.md:14115`](uKit_pstack_Master_v6.md#L14115)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,151 | <code>521. Skill Router Should Prefer Existing Evidence</code> ([`uKit_pstack_Master_v6.md:14151`](uKit_pstack_Master_v6.md#L14151)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,171 | <code>522. Skill Artifact Cache</code> ([`uKit_pstack_Master_v6.md:14171`](uKit_pstack_Master_v6.md#L14171)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,186 | <code>523. Skill Freshness</code> ([`uKit_pstack_Master_v6.md:14186`](uKit_pstack_Master_v6.md#L14186)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,199 | <code>524. Skill Scope and Four-Core Models</code> ([`uKit_pstack_Master_v6.md:14199`](uKit_pstack_Master_v6.md#L14199)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,223 | <code>525. Core Skill Auto-Invocation Matrix</code> ([`uKit_pstack_Master_v6.md:14223`](uKit_pstack_Master_v6.md#L14223)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,241 | <code>526. Skill Routing Is a Policy Engine</code> ([`uKit_pstack_Master_v6.md:14241`](uKit_pstack_Master_v6.md#L14241)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,273 | <code>527. Skill Suppression</code> ([`uKit_pstack_Master_v6.md:14273`](uKit_pstack_Master_v6.md#L14273)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,295 | <code>528. Skill Precedence</code> ([`uKit_pstack_Master_v6.md:14295`](uKit_pstack_Master_v6.md#L14295)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,326 | <code>529. Manual User Override Still Supported</code> ([`uKit_pstack_Master_v6.md:14326`](uKit_pstack_Master_v6.md#L14326)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,342 | <code>530. Aliases for Human Convenience</code> ([`uKit_pstack_Master_v6.md:14342`](uKit_pstack_Master_v6.md#L14342)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,368 | <code>531. Skill Discovery UX</code> ([`uKit_pstack_Master_v6.md:14368`](uKit_pstack_Master_v6.md#L14368)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,382 | <code>532. `ukit explain skills`</code> ([`uKit_pstack_Master_v6.md:14382`](uKit_pstack_Master_v6.md#L14382)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,403 | <code>533. Skill Metrics</code> ([`uKit_pstack_Master_v6.md:14403`](uKit_pstack_Master_v6.md#L14403)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,420 | <code>534. Skill Self-Improvement</code> ([`uKit_pstack_Master_v6.md:14420`](uKit_pstack_Master_v6.md#L14420)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,438 | <code>535. Skill Merge Detection</code> ([`uKit_pstack_Master_v6.md:14438`](uKit_pstack_Master_v6.md#L14438)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,456 | <code>536. Skill Duplication Similarity Check</code> ([`uKit_pstack_Master_v6.md:14456`](uKit_pstack_Master_v6.md#L14456)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,475 | <code>537. Recommended Folder Model</code> ([`uKit_pstack_Master_v6.md:14475`](uKit_pstack_Master_v6.md#L14475)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,499 | <code>538. Recommended Skill Registry Fields</code> ([`uKit_pstack_Master_v6.md:14499`](uKit_pstack_Master_v6.md#L14499)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,535 | <code>539. Skill Source Provenance</code> ([`uKit_pstack_Master_v6.md:14535`](uKit_pstack_Master_v6.md#L14535)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,549 | <code>540. Skill Maturity</code> ([`uKit_pstack_Master_v6.md:14549`](uKit_pstack_Master_v6.md#L14549)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,562 | <code>541. Skill Eval</code> ([`uKit_pstack_Master_v6.md:14562`](uKit_pstack_Master_v6.md#L14562)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,583 | <code>542. Skill Context Pollution Test</code> ([`uKit_pstack_Master_v6.md:14583`](uKit_pstack_Master_v6.md#L14583)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,595 | <code>543. Minimal Core Philosophy</code> ([`uKit_pstack_Master_v6.md:14595`](uKit_pstack_Master_v6.md#L14595)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,613 | <code>544. Recommended Design Automation Default</code> ([`uKit_pstack_Master_v6.md:14613`](uKit_pstack_Master_v6.md#L14613)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,646 | <code>545. Recommended "Design Trend" Auto-flow</code> ([`uKit_pstack_Master_v6.md:14646`](uKit_pstack_Master_v6.md#L14646)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,683 | <code>546. Final Design Automation Thesis</code> ([`uKit_pstack_Master_v6.md:14683`](uKit_pstack_Master_v6.md#L14683)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,716 | <code>547. Final Skill System Thesis</code> ([`uKit_pstack_Master_v6.md:14716`](uKit_pstack_Master_v6.md#L14716)) | Capability policy, design, and experiment inputs | M02/M03/M06 |
| 14,736 | <code>548. Decisions Recommended for uKit</code> ([`uKit_pstack_Master_v6.md:14736`](uKit_pstack_Master_v6.md#L14736)) | Capability policy, design, and experiment inputs | M02/M03/M06 |

### VI — Full upstream intake before reduction

| Line | Section | Coverage disposition | Detailed destination |
|---:|---|---|---|
| 14,802 | <code>PART VI — Full pstack Intake Catalog Before Reduction</code> ([`uKit_pstack_Master_v6.md:14802`](uKit_pstack_Master_v6.md#L14802)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 14,841 | <code>549. Canonical pstack Research Sources</code> ([`uKit_pstack_Master_v6.md:14841`](uKit_pstack_Master_v6.md#L14841)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 14,879 | <code>550. Current Upstream Shape</code> ([`uKit_pstack_Master_v6.md:14879`](uKit_pstack_Master_v6.md#L14879)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 14,929 | <code>551. Full 23-Playbook Intake</code> ([`uKit_pstack_Master_v6.md:14929`](uKit_pstack_Master_v6.md#L14929)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 15,602 | <code>552. Playbook Coverage Map</code> ([`uKit_pstack_Master_v6.md:15602`](uKit_pstack_Master_v6.md#L15602)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 15,653 | <code>553. Full Explicit Skill Intake</code> ([`uKit_pstack_Master_v6.md:15653`](uKit_pstack_Master_v6.md#L15653)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,304 | <code>554. Explicit Skill Source Root</code> ([`uKit_pstack_Master_v6.md:16304`](uKit_pstack_Master_v6.md#L16304)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,339 | <code>555. Two Important pstack Subagents</code> ([`uKit_pstack_Master_v6.md:16339`](uKit_pstack_Master_v6.md#L16339)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,420 | <code>556. Full 23-Principle Intake</code> ([`uKit_pstack_Master_v6.md:16420`](uKit_pstack_Master_v6.md#L16420)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,871 | <code>557. Principle Grouping Proposed for uKit</code> ([`uKit_pstack_Master_v6.md:16871`](uKit_pstack_Master_v6.md#L16871)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,918 | <code>558. Principles Should Be Indexed, Not Fully Loaded</code> ([`uKit_pstack_Master_v6.md:16918`](uKit_pstack_Master_v6.md#L16918)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,942 | <code>559. Verification as a First-Class Subsystem</code> ([`uKit_pstack_Master_v6.md:16942`](uKit_pstack_Master_v6.md#L16942)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 16,976 | <code>560. Verification Skill Bootstrap Concept</code> ([`uKit_pstack_Master_v6.md:16976`](uKit_pstack_Master_v6.md#L16976)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,002 | <code>561. Verification Feature Map</code> ([`uKit_pstack_Master_v6.md:17002`](uKit_pstack_Master_v6.md#L17002)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,027 | <code>562. Verification Drift</code> ([`uKit_pstack_Master_v6.md:17027`](uKit_pstack_Master_v6.md#L17027)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,049 | <code>563. Real Artifact Verification</code> ([`uKit_pstack_Master_v6.md:17049`](uKit_pstack_Master_v6.md#L17049)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,093 | <code>564. Build Green Is Not Enough</code> ([`uKit_pstack_Master_v6.md:17093`](uKit_pstack_Master_v6.md#L17093)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,115 | <code>565. Build & Clean Intake</code> ([`uKit_pstack_Master_v6.md:17115`](uKit_pstack_Master_v6.md#L17115)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,140 | <code>566. Code Deslop vs Prose Unslop</code> ([`uKit_pstack_Master_v6.md:17140`](uKit_pstack_Master_v6.md#L17140)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,163 | <code>567. Technical Writing Intake</code> ([`uKit_pstack_Master_v6.md:17163`](uKit_pstack_Master_v6.md#L17163)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,196 | <code>568. PR Writing as Briefing</code> ([`uKit_pstack_Master_v6.md:17196`](uKit_pstack_Master_v6.md#L17196)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,221 | <code>569. Overnight / Long-Running Work Intake</code> ([`uKit_pstack_Master_v6.md:17221`](uKit_pstack_Master_v6.md#L17221)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,246 | <code>570. Autonomous Heartbeat Loop</code> ([`uKit_pstack_Master_v6.md:17246`](uKit_pstack_Master_v6.md#L17246)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,270 | <code>571. No-Progress Change Rejection</code> ([`uKit_pstack_Master_v6.md:17270`](uKit_pstack_Master_v6.md#L17270)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,287 | <code>572. Escape Hatch Contract</code> ([`uKit_pstack_Master_v6.md:17287`](uKit_pstack_Master_v6.md#L17287)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,311 | <code>573. Worktree Isolation Intake</code> ([`uKit_pstack_Master_v6.md:17311`](uKit_pstack_Master_v6.md#L17311)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,331 | <code>574. Arena vs Swarm Intake</code> ([`uKit_pstack_Master_v6.md:17331`](uKit_pstack_Master_v6.md#L17331)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,354 | <code>575. Interrogate Intake</code> ([`uKit_pstack_Master_v6.md:17354`](uKit_pstack_Master_v6.md#L17354)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,379 | <code>576. Review Finding Triage</code> ([`uKit_pstack_Master_v6.md:17379`](uKit_pstack_Master_v6.md#L17379)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,397 | <code>577. Reflection / Self-Improvement Intake</code> ([`uKit_pstack_Master_v6.md:17397`](uKit_pstack_Master_v6.md#L17397)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,423 | <code>578. One Session Is Not a Rule</code> ([`uKit_pstack_Master_v6.md:17423`](uKit_pstack_Master_v6.md#L17423)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,447 | <code>579. Skill Change Should Be Evaluated</code> ([`uKit_pstack_Master_v6.md:17447`](uKit_pstack_Master_v6.md#L17447)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,464 | <code>580. Blind Eval Intake</code> ([`uKit_pstack_Master_v6.md:17464`](uKit_pstack_Master_v6.md#L17464)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,480 | <code>581. Skill Authoring Intake</code> ([`uKit_pstack_Master_v6.md:17480`](uKit_pstack_Master_v6.md#L17480)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,505 | <code>582. Skill Overlap Gate</code> ([`uKit_pstack_Master_v6.md:17505`](uKit_pstack_Master_v6.md#L17505)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,530 | <code>583. External Dependencies Intake</code> ([`uKit_pstack_Master_v6.md:17530`](uKit_pstack_Master_v6.md#L17530)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,557 | <code>584. control-cli Concept</code> ([`uKit_pstack_Master_v6.md:17557`](uKit_pstack_Master_v6.md#L17557)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,581 | <code>585. control-ui Concept</code> ([`uKit_pstack_Master_v6.md:17581`](uKit_pstack_Master_v6.md#L17581)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,605 | <code>586. create-skill Concept</code> ([`uKit_pstack_Master_v6.md:17605`](uKit_pstack_Master_v6.md#L17605)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,623 | <code>587. Automation Pack Intake — Benny</code> ([`uKit_pstack_Master_v6.md:17623`](uKit_pstack_Master_v6.md#L17623)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,670 | <code>588. Automation Pack != Skill</code> ([`uKit_pstack_Master_v6.md:17670`](uKit_pstack_Master_v6.md#L17670)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,688 | <code>589. Model Configuration Intake</code> ([`uKit_pstack_Master_v6.md:17688`](uKit_pstack_Master_v6.md#L17688)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,714 | <code>590. Same-Model Panels Remain Valid</code> ([`uKit_pstack_Master_v6.md:17714`](uKit_pstack_Master_v6.md#L17714)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,729 | <code>591. Guide-Level Intake — 10 Themes</code> ([`uKit_pstack_Master_v6.md:17729`](uKit_pstack_Master_v6.md#L17729)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,752 | <code>592. uKit Documentation Could Mirror Capability Journey</code> ([`uKit_pstack_Master_v6.md:17752`](uKit_pstack_Master_v6.md#L17752)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,773 | <code>593. Recipes Are Important</code> ([`uKit_pstack_Master_v6.md:17773`](uKit_pstack_Master_v6.md#L17773)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,797 | <code>594. Pitfalls as Negative Requirements</code> ([`uKit_pstack_Master_v6.md:17797`](uKit_pstack_Master_v6.md#L17797)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,816 | <code>595. Negative Requirements Should Be Testable</code> ([`uKit_pstack_Master_v6.md:17816`](uKit_pstack_Master_v6.md#L17816)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,837 | <code>596. pstack Concept → uKit Subsystem Matrix</code> ([`uKit_pstack_Master_v6.md:17837`](uKit_pstack_Master_v6.md#L17837)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,894 | <code>597. Proposed Expanded uKit Subsystem Set</code> ([`uKit_pstack_Master_v6.md:17894`](uKit_pstack_Master_v6.md#L17894)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,930 | <code>598. "Capture Everything, Implement Nothing Yet" Status</code> ([`uKit_pstack_Master_v6.md:17930`](uKit_pstack_Master_v6.md#L17930)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,968 | <code>599. Research Status Field</code> ([`uKit_pstack_Master_v6.md:17968`](uKit_pstack_Master_v6.md#L17968)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 17,984 | <code>600. Do Not Confuse Research Completeness With Implementation Scope</code> ([`uKit_pstack_Master_v6.md:17984`](uKit_pstack_Master_v6.md#L17984)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,002 | <code>601. Master Document Is Not Runtime Prompt</code> ([`uKit_pstack_Master_v6.md:18002`](uKit_pstack_Master_v6.md#L18002)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,025 | <code>602. Future Research Index</code> ([`uKit_pstack_Master_v6.md:18025`](uKit_pstack_Master_v6.md#L18025)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,045 | <code>603. Master TOC / Index Requirement</code> ([`uKit_pstack_Master_v6.md:18045`](uKit_pstack_Master_v6.md#L18045)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,069 | <code>604. Source Snapshot Note</code> ([`uKit_pstack_Master_v6.md:18069`](uKit_pstack_Master_v6.md#L18069)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,089 | <code>605. Intake Completeness Checklist</code> ([`uKit_pstack_Master_v6.md:18089`](uKit_pstack_Master_v6.md#L18089)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,131 | <code>606. What We Intentionally Do NOT Decide Yet</code> ([`uKit_pstack_Master_v6.md:18131`](uKit_pstack_Master_v6.md#L18131)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,152 | <code>607. Next Phase After Capture</code> ([`uKit_pstack_Master_v6.md:18152`](uKit_pstack_Master_v6.md#L18152)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,180 | <code>608. Proposed Bottleneck Categories for Later</code> ([`uKit_pstack_Master_v6.md:18180`](uKit_pstack_Master_v6.md#L18180)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,206 | <code>609. Reduction Principle for Later</code> ([`uKit_pstack_Master_v6.md:18206`](uKit_pstack_Master_v6.md#L18206)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,229 | <code>610. Likely Merge Opportunities Later</code> ([`uKit_pstack_Master_v6.md:18229`](uKit_pstack_Master_v6.md#L18229)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,268 | <code>611. Likely Must-Keep Foundations</code> ([`uKit_pstack_Master_v6.md:18268`](uKit_pstack_Master_v6.md#L18268)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,290 | <code>612. Full Intake Thesis</code> ([`uKit_pstack_Master_v6.md:18290`](uKit_pstack_Master_v6.md#L18290)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,314 | <code>613. Working Decision</code> ([`uKit_pstack_Master_v6.md:18314`](uKit_pstack_Master_v6.md#L18314)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |
| 18,355 | <code>614. Research Phase Completion Marker</code> ([`uKit_pstack_Master_v6.md:18355`](uKit_pstack_Master_v6.md#L18355)) | Source intake and provenance | TRACEABILITY; implementation-time upstream revalidation |

## Coverage Maintenance

When the master changes, regenerate or update this inventory, add any new named capability to TRACEABILITY, and fail documentation verification if a named ID is missing or duplicated. Line anchors are inventory aids; concept IDs and headings are the stable trace keys. M07 remains a separately traced post-master extension and does not change this inventory's master-derived counts.
