# Changelog archive: 5.2.92

## 5.2.92 - 2026-12-27

### Fixes
- **Hashing in the native engine is faster than Node again on Apple M-series Macs**; Linux ARM and Windows ARM get the same fix, not timed there. Its SHA-256 did not use the processor's own instructions, so hashing project files was slower than the JavaScript it replaces. On an M-series Mac hashing takes more than a third less time than in 5.2.91 (125 ms instead of 198 ms for 7200 files). Results are the same; nothing has to be configured.
