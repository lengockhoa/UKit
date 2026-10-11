# Context-threshold simulation — corrected (LIMITED validity)

Script: `context-threshold-sim.mjs` (reads local OMP session rows; no LLM call). 151,989 non-zero-input requests.

**Observed:** 28.39% of requests > 100K; 12.13B prompt tokens; 164 compactions; 13 requests > 350K (all 350–370K, each followed by compaction); single-step jumps up to ~+144K; compaction tokensBefore p50 223K / p90 351K / max 547K.

**Hypothetical** (90K compaction threshold; post-compaction size drawn from observed tokensAfter p25/p50/p90 = 34K/44K/60K; natural growth = positive request-to-request deltas):

| compaction fires | requests > 100K | prompt tokens | vs observed |
|---|---|---|---|
| exactly at 90K | 0.06–0.08% | 7.6–8.5B | −30% … −37% |
| 20K late (overshoot) | 6.6–8.8% | 8.4–9.2B | −24% … −31% |

Earlier "0% over 100K, −35%" assumed compaction always fires in time and a median post-size: the **upper bound**. Realistic range: **≈ −24% … −37% prompt tokens, 0.1–9% of requests still > 100K**.

Not modelled (so validity is LIMITED): summarisation request cost, cache hit loss after compaction, quality loss, session-behaviour change. Pricing for the observed models is unknown → no cost figure. GLM 394–403K: UNKNOWN (no local data). Native compaction is a soft trigger, not a request cap; single jumps past 100K still occur.
