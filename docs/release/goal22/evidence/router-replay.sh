#!/bin/bash
# Deterministic router replay: released 5.2.28 vs candidate, same fixture repo shape, same prompts.
D=$(cat /tmp/g22ab.dir)
PROMPTS=(
  "H1|fix the race condition in the auth token migration when updating"
  "H2|Hãy research cách giảm thời gian test. Cải tiến lại giảm thời gian test cho tôi, và apply"
  "H3|giảm thời gian chạy test xuống dưới 10 phút"
  "H4|làm test chạy nhanh hơn"
  "H5|fix the updater"
  "H6|Review auth token permission flow and fix what is wrong"
  "C1|the app feels slow"
  "C2|tại sao test chạy chậm vậy?"
  "C3|build a CSV export"
  "C4|the dashboard takes 8 seconds to load"
  "C5|research two approaches for caching and recommend one, do not change code"
  "C6|fix typo in README"
)
for v in rel cand; do
  cd "$D/$v-proj" || exit 1
  for p in "${PROMPTS[@]}"; do
    id=${p%%|*}; text=${p#*|}
    out=$(HOME="$D/$v-home" node .claude/ukit/index/route-task.mjs "$text" 2>&1)
    pol=$(echo "$out" | grep -o 'policy=[a-z-]*' | head -1)
    nxt=$(echo "$out" | grep -m1 '^next:' | cut -c1-60)
    pb=$(echo "$out" | grep -m1 '^playbook:' | awk '{print $2}')
    echo "$v|$id|${pol:-policy=-}|${pb:--}|$nxt"
  done
done
