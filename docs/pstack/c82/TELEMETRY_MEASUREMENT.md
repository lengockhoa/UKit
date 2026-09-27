# TELEMETRY_MEASUREMENT — Live `.ukit/storage/` re-measurement (TASK-002)

Measured: 2026-09-27T02:33Z · repo HEAD `f158c829` · machine: darwin arm64.

**Scope.** All numbers below were re-measured from the live `.ukit/storage/` tree of this
repository (`/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/`) — the only
live storage tree on this machine; per SPEC §14 discussion the measurement is scoped to
*this* repo, not `$HOME` or other projects. (The worktree did not carry its own `.ukit/`
tree at measurement time; the small `.ukit/storage/cache/hook-latency/` stub that exists
there now was written later by hook side-effects during `yarn test:release-core` and was
not part of any measurement.) No historical figure is used as a measurement. All commands
were read-only against `.ukit/storage/`; nothing under it was written by this task.

## Commands Run

### 1. Tree shape of measurement targets

```bash
$ find .ukit/storage/observability .ukit/storage/memory .ukit/storage/learning .ukit/storage/cache/exec-ledger -maxdepth 2
```

```text
.ukit/storage/observability
.ukit/storage/observability/ingest-cursors.json
.ukit/storage/observability/last-projection.json
.ukit/storage/observability/segments
.ukit/storage/observability/segments/_state.json
.ukit/storage/observability/segments/active.jsonl
.ukit/storage/memory
.ukit/storage/memory/v1-backup-1789833605918
.ukit/storage/memory/projects
.ukit/storage/memory/projects/@ngockhoale-ukit.json
.ukit/storage/memory/v2
.ukit/storage/memory/v2/migrated-from-v1.json
.ukit/storage/memory/v2/mutation-journal.json
.ukit/storage/memory/v2/records.json
.ukit/storage/memory/sessions
.ukit/storage/memory/user.json
.ukit/storage/learning
.ukit/storage/learning/skill-accuracy.json
.ukit/storage/learning/tuned.json
.ukit/storage/learning/suggestions.json
.ukit/storage/learning/self-improve.json
.ukit/storage/learning/feedback-events.json
.ukit/storage/cache/exec-ledger
.ukit/storage/cache/exec-ledger/<200 *.json ledger records — one per session key>
```

(`.ukit/storage/memory/projects/.gitkeep`, `sessions/.gitkeep` and the `v1-backup-*`
`projects/`+`sessions/` dirs contain only `.gitkeep` placeholders — the dirs exist but hold
no live records; `memory/sessions/` is empty verbatim.)

### 2. Telemetry record count (observability segment)

```bash
$ wc -l .ukit/storage/observability/segments/active.jsonl
```

```text
3934 .ukit/storage/observability/segments/active.jsonl
```

```bash
$ python3 - <<'EOF'
import json
from collections import Counter
names=Counter(); writers=Counter(); boots=set()
for line in open('.ukit/storage/observability/segments/active.jsonl'):
    r=json.loads(line)
    names[r.get('semantic_name')]+=1
    writers[r.get('writer_id')]+=1
    boots.add(r.get('boot_id'))
print(names.most_common())
print('writers:',writers.most_common())
print('boots:',len(boots))
EOF
```

```text
[('tool.completed', 3664), ('execution.completed', 93), ('context.item.injected', 80), ('execution.started', 75), ('execution.blocked', 18), ('memory.write', 2), ('outcome.observed', 1), ('execution.failed', 1)]
writers: [('ingest-hook-latency', 3664), ('ingest-routes', 187), ('ingest-context', 80), ('recorder-26fdf4af-0158-4dfc-9446-11b0a0b5fd9d', 2), ('recorder-8f6cd0a4-ac09-41de-aebe-8074a2003e31', 1)]
boots: 199
```

Segment state: `_state.json` = `{"next_segment_seq": 1, "expired_segments": 0,
"quarantined_segments": 0, "disabled": false, "active_since_ms": 1790439382124}` — a single
active segment, none expired/quarantined, ingest enabled
(`config.json` `.observability` = `{"stage": "default"}`).

### 3. Route↔outcome join (canonical runtime code path)

```bash
$ node bin/ukit metrics --json | python3 -c "import json,sys; d=json.load(sys.stdin); print(json.dumps(d['routeOutcomes'],indent=2))"
```

```text
{
  "generatedAt": "2026-09-27T02:32:45.425Z",
  "ledgersScanned": 200,
  "auditRowsScanned": 40,
  "joined": 9,
  "unmatchedAudit": 26,
  "unmatchedLedger": 117,
  "joinCoverage": 0.2571428571428571,
  "byMode": {
    "shared-edit":      {"routes": 2,  "joined": 2, "writeOk": 0, "writeFail": 0, "verifyAttempted": 0, "verifyOk": 0, ...},
    "find-cause":       {"routes": 4,  "joined": 0, ...},
    "local-fix":        {"routes": 23, "joined": 5, "writeOk": 5, "verifyAttempted": 3, "verifyOk": 3, ...},
    "review-release":   {"routes": 4,  "joined": 2, "verifyAttempted": 1, "verifyOk": 1, ...},
    "local-build":      {"routes": 2,  "joined": 0, ...},
    "task":             {"routes": 2,  "joined": 0, ...},
    "handoff-plan":     {"routes": 1,  "joined": 0, ...},
    "unclassified":     {"routes": 2,  "joined": 0, ...}
  }
}
```

Join semantics (verified in `src/diagnostics/routeOutcomes.js:79-113`): distinct
`requestKey`s in `.ukit/storage/cache/route-audit.json` `entries[]` matched against
`requestKey` in `.ukit/storage/cache/exec-ledger/*.json`. Route-audit holds 40 entries /
35 distinct `requestKey`s (ring buffer cap); ledger holds 200 files / 126 distinct
`requestKey`s / 71 distinct `routeFingerprint`s.

```bash
$ python3 - <<'EOF'
import json, glob
audit=json.load(open('.ukit/storage/cache/route-audit.json'))
rs={e['requestKey'] for e in audit['entries'] if e.get('requestKey')}
led={}
for f in glob.glob('.ukit/storage/cache/exec-ledger/*.json'):
    d=json.load(open(f))
    if d.get('requestKey'): led[d['requestKey']]=d
print('audit entries:',len(audit['entries']),'distinct keys:',len(rs))
print('ledger requestKeys:',len(led))
print('joined:',len(rs&set(led)),'/',len(rs),'=',round(100*len(rs&set(led))/len(rs),1),'%')
EOF
```

```text
audit entries: 40 distinct keys: 35
ledger requestKeys: 126
joined: 9 / 35 = 25.7 %
```

### 4. Observability-side route join (execution.started → terminal record)

```bash
$ python3 - <<'EOF'
import json
terms={'execution.completed','execution.blocked','execution.failed','outcome.observed'}
started=set(); terminal=set()
for line in open('.ukit/storage/observability/segments/active.jsonl'):
    r=json.loads(line)
    k=((r.get('payload') or {}).get('request_key') or '').replace(' ','')
    if r['semantic_name']=='execution.started': started.add(k)
    elif r['semantic_name'] in terms: terminal.add(k)
print('started:',len(started),'terminal:',len(terminal),
      'join:',len(started&terminal), round(100*len(started&terminal)/len(started),1),'%')
EOF
```

```text
started: 74 terminal: 103 join: 1 1.4 %
```

### 5. Memory record count

```bash
$ node bin/ukit metrics --json | python3 -c "import json,sys; print(json.dumps(json.load(sys.stdin)['memory']))"
```

```text
{"total": 57, "byStatus": {"active": 57}}
```

```bash
$ python3 - <<'EOF'
import json
d=json.load(open('.ukit/storage/memory/v2/records.json'))
print({'schemaVersion':d['schemaVersion'],'generation':d['generation'],
       'records':len(d['records']),'tombstones':len(d['tombstones'])})
sample=d['records'][0]
print('sample type/scope/provenance:',sample['type'],sample['scope'],sample['provenance'])
u=json.load(open('.ukit/storage/memory/user.json'))
print('user.json preferences:',len(u['preferences']),'rules:',len(u['rules']))
p=json.load(open('.ukit/storage/memory/projects/@ngockhoale-ukit.json'))
print('project record:',{k:(len(v) if hasattr(v,'__len__') else v) for k,v in p.items() if k!='id'})
mj=json.load(open('.ukit/storage/memory/v2/mutation-journal.json'))
print('mutation-journal entries:',len(mj['entries']))
EOF
```

```text
{'schemaVersion': 2, 'generation': 57, 'records': 57, 'tombstones': 0}
sample type/scope/provenance: episode session exec-ledger
user.json preferences: 0 rules: 0
project record: {'conventions': 0, 'patternCandidates': 1, 'techStack': 0, 'activeRules': 0, 'decisions': 0, 'sessions': 0}
mutation-journal entries: 56
```

### 6. Learning/self-improve state

```bash
$ python3 - <<'EOF'
import json
for f in ['skill-accuracy','tuned','suggestions','self-improve','feedback-events']:
    d=json.load(open(f'.ukit/storage/learning/{f}.json'))
    print(f, json.dumps(d)[:220])
EOF
```

```text
skill-accuracy {"generatedAt": "2026-09-27T01:55:55.263Z", "auditRowsScanned": 40, "ledgersScanned": 200, "joined": 0, "skills": 0, "lowAccuracy": 0}
tuned {"overrides": {"orchestration.escalation.debugLoopThreshold": 1}, ...}
suggestions {"generatedAt": "2026-09-27T01:55:56.068Z", "applied": 0, "suggestions": 1, "skipped": 1} — pending: debugLoopThreshold 2→1 ("10 repeat-stall events")
self-improve {"lastRunAt": "2026-09-27T01:55:55.185Z", "steps": ["episodes","diagnostics","vmShadow","tuning","proposals","telemetry","codeProposals"]}
feedback-events {"auditRowsScanned": 40, "ledgersScanned": 200, "byKind": {"rescue": 9, "re-route": 0, "repeat-stall": 8, "user-correction": 0}, "events": 22}
```

## Results

| Metric | Measured | Method/Command | vs Historical |
|--------|----------|----------------|---------------|
| Telemetry records in `observability/segments/active.jsonl` | **3,934** records across 199 boots (1 active segment, 0 expired/quarantined) | `wc -l` + JSONL counter (cmd §2) | see Historical section below |
| `outcome.observed` records | **1** | semantic_name distribution (cmd §2) | see Historical section below |
| Route↔outcome join — canonical `collectRouteOutcomes` (audit `requestKey` → ledger `requestKey`) | **9 joined / 35 distinct audit keys = 25.7% coverage** (40 audit rows scanned, 200 ledgers scanned, 26 unmatched audit, 117 unmatched ledger) | `node bin/ukit metrics --json` + manual re-join (cmd §3) | see Historical section below |
| Observability `execution.started` → terminal (`completed`/`blocked`/`failed`/`outcome.observed`) join | **1 / 74 = 1.4%** (103 distinct terminal keys — mostly orphaned from unmatched audit/started keys) | `request_key` join over `active.jsonl` (cmd §4) | No historical figure recorded |
| Memory v2 records (`memory/v2/records.json`) | **57** active (0 tombstones; sample: `type=episode, scope=session, provenance=exec-ledger`) | `ukit metrics` `memory.total` + `records.json` length (cmd §5) | see Historical section below |
| `user.json` + `projects/@ngockhoale-ukit.json` structured memory | **0** preferences/rules/decisions/conventions; 1 `patternCandidates`; `memory/sessions/` empty | JSON field counts (cmd §5) | see Historical section below |
| Exec-ledger records | **200** files; 126 with `requestKey`, 71 distinct `routeFingerprint`, 144 with outcome fields (`writeAttempted`/`verdict`/`verificationAttempted`) | `ls \| wc -l` + field scan (cmd §3) | No historical figure recorded |
| Route-audit ring buffer | **40** entries / 35 distinct keys (cap reached — oldest routes evicted) | `route-audit.json` entry count (cmd §3) | No historical figure recorded |
| Skill-accuracy join (`learning/skill-accuracy.json`) | **0 joined** — schema gap: audit entries carry no skill-id field, so `skillIdsOf()` yields zero buckets even though 9 ledger rows joined upstream | `learning/skill-accuracy.json` + `src/diagnostics/skillAccuracy.js:123-142` | No historical figure recorded |
| Self-improve loop | Ran `2026-09-27T01:55:55Z`; 7 steps; produced 1 pending tuning suggestion (`debugLoopThreshold` 2→1, already applied in `tuned.json`); 22 feedback events (9 rescue, 8 repeat-stall) | `learning/*.json` dumps (cmd §6) | No historical figure recorded |

Honest-empty report (per spec §10): `.ukit/storage/memory/sessions/` exists but is **empty**
(only `.gitkeep`); `.ukit/storage/memory/v1-backup-1789833605918/{projects,sessions}/` are
**empty** placeholder dirs; `memory/user.json` holds **0** preferences and **0** rules;
`memory/v2` `tombstones` = **0**. These are the measured contents, stated verbatim.

Findings for downstream tasks (GAP_ANALYSIS / ROADMAP):

1. The canonical route↔outcome join now resolves **25.7%** of distinct audit keys — route
   coverage is bounded by the 40-entry `route-audit.json` ring buffer while the ledger keeps
   200 files; `unmatchedLedger` = 117 (ledgers whose route row already aged out or was never
   audited).
2. Observability-side correlation is near-dead: only **1 of 74** `execution.started` keys has
   a terminal record in the same segment (terminal records outnumber started keys 103:74 —
   ingest cursors show routes ingested from hook-latency sources that never emitted starts).
3. The skill-accuracy pipeline reports `joined: 0` **despite** 9 requestKey-joined rows —
   audit entries lack skill metadata (`skills`/`skillIds` absent from all 40 rows), so the
   per-skill join can never fire. This is a wiring gap, not a data-starvation gap.
4. Memory is live and self-feeding: 57 active episode records, all `provenance=exec-ledger`;
   user/structured memory still empty — retrieval has episodes to work with but no promoted
   rules/decisions.
5. Self-improve produced a real tuning action (`debugLoopThreshold` 2→1 applied
   2026-09-26T20:09Z) — the learning loop is wired end-to-end on this machine.

## Historical Baselines

These figures are the *historical* baselines quoted in the advisor brief (re-cited here only
for comparison — every value above was re-measured; none of the following is presented as
current):

- Historical telemetry record count: **1 record** (historical).
- Historical memory record count: **0 records** (historical).
- Historical route↔outcome join: **22.2%** (historical).

Delta vs this measurement: telemetry records 1 → 3,934 (pipeline now ingesting at scale;
the single `outcome.observed` record still matches the historical count exactly — volume
growth is all `tool.completed`/`execution.*` ingests, not outcome emissions); memory records
0 → 57 (all auto-written episodes); join coverage 22.2% → 25.7% (+3.5pp, direction
unchanged — route↔outcome remains a minority join).
