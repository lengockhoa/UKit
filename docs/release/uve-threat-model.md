# UVE evidence threat model

Scope: the evidence store (`.ukit/storage/uve/evidence/`) and the gate record (`gate.json`).

## Integrity

- Every evidence record and gate record carries `integrity = "hmac1:" + HMAC-SHA256(secret, canonical(body))`.
- The secret is a per-install 32-byte random value at `~/.ukit/uve-integrity.key` (user layer, outside every project, never packaged in npm), mode 0600 where the OS supports it (a chmod failure on Windows is ignored). Created on first signing with `crypto.randomBytes`; reading never creates it.
- Verification never trusts a record when the key is missing or unreadable: the test is re-run and a new key is made when the next record is written. Old records then fail and are re-run.
- Legacy records (bare sha256 `integrity`) are rejected as `legacy-integrity`: re-run, never silently re-signed.

## Boundary

- Defeated: an attacker who can only write the evidence store/gate file (planted files, tampered CI cache, copied store) cannot recompute a valid integrity, so cache poisoning, malicious cache content, fake test result files and forged release evidence are refused.
- Out of scope: a same-user attacker who can read `~/.ukit/uve-integrity.key` (or run code as the user) can sign anything. UVE is tamper-evidence against store-only writers, not a sandbox.

## Cache key

The key hashes the values of allow-listed environment variables (`ENV_ALLOWLIST`), never the raw values (NODE_OPTIONS may carry secrets); a value change invalidates cached evidence.
