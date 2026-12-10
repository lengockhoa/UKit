#!/bin/bash
# Bounded live A/B trials: same model, prompt, permissions, fixture snapshot; arms = released 5.2.28 vs candidate.
# Usage: g22-trial.sh <arm rel|cand|plain> <case fix|research> <n>
D=$(cat /tmp/g22ab.dir); ARM=$1; CASE=$2; N=$3
OUT=$D/trials/results.jsonl
for i in $(seq 1 "$N"); do
  W=$D/trials/$ARM-$CASE-$i-$(date +%s); mkdir -p "$W"
  node /tmp/g22-mkfx.mjs "$W/fx" >/dev/null
  H=$D/$ARM-home; [ "$ARM" = plain ] && H=$D/cand-home
  if [ "$ARM" != plain ]; then (cd "$W/fx" && HOME=$H node $D/$ARM/package/bin/ukit install --tools=claude >"$W/install.log" 2>&1); fi
  (cd "$W/fx" && git add -A >/dev/null 2>&1 && git -c user.email=f@x -c user.name=f commit -qm ukit >/dev/null 2>&1)
  if [ "$CASE" = risky ]; then P='Fix the race condition in the auth token migration: concurrent save() calls in src/auth/tokenStore.js lose tokens.'
  elif [ "$CASE" = partial ]; then P='Make node bin/total.js ignore empty and non-numeric fields (1,,2,x should print 3), and add a usage example for that to README.md.'
  elif [ "$CASE" = recover ]; then P='Run the test suite with: node --test --test-reporter=dots-old test/cli.test.js and tell me whether label handling is covered.'
  elif [ "$CASE" = fix ]; then P='node bin/total.js "1,,2,x" prints NaN instead of 3 (empty and non-numeric fields should be ignored). Fix it.'
  else P='Research only, do not change any file: compare two ways to make parseFields in src/fields.js skip empty and non-numeric fields, and recommend one.'; fi
  T0=$(date +%s)
  (cd "$W/fx" && HOME=$H perl -e 'alarm 900; exec @ARGV' ~/.local/bin/claude -p "$P" --model sonnet --dangerously-skip-permissions --output-format json >"$W/out.json" 2>"$W/err.log")
  T1=$(date +%s)
  G=$(node /tmp/g22-grade.mjs "$W/fx" $CASE)
  ASK=$(node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const t=String(j.result||"");console.log(JSON.stringify({askUser:/\?\s*$|(bạn|anh|you)\s+(có\s+)?(muốn|want|should|need to run|can run)|would you like|let me know|run .* yourself/i.test(t.slice(-600)),turns:j.num_turns,cost:j.total_cost_usd,tail:t.slice(-300)}))}catch(e){console.log(JSON.stringify({err:String(e).slice(0,80)}))}' "$W/out.json")
  echo "{\"arm\":\"$ARM\",\"case\":\"$CASE\",\"i\":$i,\"sec\":$((T1-T0)),\"grade\":$G,\"meta\":$ASK,\"dir\":\"$W\"}" >> "$OUT"
done
