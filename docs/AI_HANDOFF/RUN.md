Command: handoff-fullstack
Goal: C19 full run (TASK-013..032) + TASK-033 + archive plan/proposal cuối run. C18 DONE: pushed a9a4092.
Base: main
Phase: R4.5 (auto-fix, round 1)
Cursor: Phase A XONG — đủ 22 verdict trên disk. critical_block {014,016,023,024,025,026,028}; changes_requested {013,015,017,018,019,020,021,027,029,030,032,033}; approved_minor {022,031,034}. Reviewer bao-opus ≠ executor bao-sonnet.
Phase B R4.5 round 1 — ĐÃ LAND main: c439dd1 (020 deep-freeze+containment), 45077ce (028 owner-stamp), 213aeef (014 bound stdin staging SIGKILL 2s + fail-closed stall), b364c06 (016 bound process-tree kill on group escape). LƯU Ý copy-back: worktree branch cũ hơn verdict → phải merge task file (giữ Reviewer Verdict, chèn Executor Report fix); copy-back loại .omp symlink; sync live mirror templates→.claude; parity test xác nhận.
Đang chạy: task-015 (phải rebase lên main vì 014 sửa cùng vision-router.sh/verification-guard.sh), task-024 (retry sau 502, nền b364c06), task-032 (classifyHang, nền b364c06).
Còn phải fix: 013,017,018,019,021,023,025,026,027,029,030,033.
Wave kế (serialize theo file conflict): F2 {015 vision-router/verification-guard, 028 async-lock.mjs}, F3 {016 hook-process.mjs, 024 async-lock.mjs+task-watchdog.test (deps 028)}, F4 {017 transcript-tail.mjs, 018 hook-chain-runner/ukit-bridge, 019 hook-telemetry.sh}, F5 {020b-021 buildIndex.js discovery, 027 execution-ledger.mjs}, F6 {023 buildIndex.js --changed}, F7 {026 execution-ledger.mjs}, F8 {029 compact-threshold/context-capacity}, F9 {030 route-task.mjs}, F10 {032 classifyHang.js}, F11 {025 stop-coordinator.mjs (deps 024,027,028)}, F12 {033 sensitive-data-guard.sh (deps 014)}.
Next: hết reviews → fix waves → copy-back (+re-render settings.json, sync live mirrors) → re-review task đã fix (round 2) → main session R5 (bump 2.4.3 + CHANGELOG + npm publish cùng cycle) → archive → Final Report.
