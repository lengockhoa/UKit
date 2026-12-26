# Changelog

All notable changes to UKit are documented here.

## 5.2.92 - 2026-12-27

### Fixes
- **Hashing in the native engine is faster than Node again on Apple M-series Macs**; Linux ARM and Windows ARM get the same fix, not timed there. Its SHA-256 did not use the processor's own instructions, so hashing project files was slower than the JavaScript it replaces. On an M-series Mac hashing takes more than a third less time than in 5.2.91 (125 ms instead of 198 ms for 7200 files). Results are the same; nothing has to be configured.

Entries for 1.0.0 through 5.2.91 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
