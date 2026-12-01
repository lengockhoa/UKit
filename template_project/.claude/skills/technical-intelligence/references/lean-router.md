# Lean router: target -> fastest read-only path

Adapted from aicodeking/leanrea@09ba4aa (MIT, © 2026 AICodeKing). UKit modifications: removed npx -y / brew install / rm -rf / runtime attach examples; pure-Node asar/Go/wasm readers via `ukit intel recon`; darwin-only commands marked with linux equivalents; outputs capped. License text: `LEANREA-LICENSE.txt`.

## Rules
- Run `ukit intel recon <target>` first; it routes by magic bytes and stat, not by file name. Most rows below are only the follow-up slice.
- Work on a derived copy under a new dir in `$TMPDIR`; never modify the target. Never delete anything outside that dir.
- Search extracted trees with `rg -uu` (hidden dirs such as `.webpack/`, `.vite/` hold the code), skipping `node_modules`.
- Never `cat` a big or minified file. Slice: `rg -uu -o '.{0,200}NEEDLE.{0,200}' F | head -20`. Cap every output with `head` or `-m`.
- Batch independent probes in ONE shell call with `;` and quoted `echo '--- name'` markers.
- Mark claims observation (cite file/offset/symbol) or inference. Not found = unknown. Static reading is not observed execution.
- A missing tool is a limitation, not a blocker: use the pure-Node recon result or the fallback in the row. Never download or install.

## Table
| Target (detect) | Path |
|---|---|
| Electron app (`*.app/Contents/Resources/app.asar`) | `ukit intel recon app.asar` reads the asar in memory (no extraction): package.json, JS inventory, IPC/preload/webPreferences surface, channel literals. `app.asar.unpacked/` holds `.node` addons (recon honours `unpacked`). Extra slice: `rg -uu -o '.{0,250}NEEDLE.{0,250}' <copy> --glob '!node_modules' \| head -20`. |
| Directory build (`dist/`, `.webpack/`, `.vite/`) | `ukit intel recon <dir> --find <literal>`; includes dot-dirs, skips `node_modules` and `.git`. |
| Web bundle / minified JS | recon reports size and `sourceMappingURL`. If the map has `sourcesContent`: `jq -r '.sources[]' F.map \| head`. For webpack, grep module ids then slice around the hit. |
| Hermes (`c6 1f bc 03`) / bytenode / V8 snapshot | recon reports the Hermes version; bytecode needs an external decompiler (not bundled) - report as unknown. `.jsc` cannot be decompiled: strings only. |
| Mach-O | recon gives arch, linked libs, exports, imports (darwin: `otool -L`, `nm -gU`, `nm -u` when present; else printable strings). Slice: `strings -a -n 6 T \| rg -v '^[_$.]' \| head -200`. Linux equivalent for ELF below. |
| ELF | recon: arch, needed libs (`readelf -dW`), exports (`nm -D --defined-only`) when present. Slice: `readelf -hSW T \| head -60`. |
| PE | recon: arch and header; `objdump -x T \| head -80` when present. |
| Go (buildinfo) | recon parses the build info in pure Node: toolchain, module path, deps, build settings. Without Go installed that is enough; `go version -m T` only if go is already present. |
| Rust | recon hints (inference): `/rustc/<40hex>` compiler commit, `crate-x.y.z/src` paths. Slice: `strings -a T \| rg -o '/rustc/[0-9a-f]{40}' \| sort -u \| head`. |
| .NET / IL | no bundled reader: report limitation; if `ilspycmd` is already installed use it on a copy. |
| Android APK / jar / zip | recon lists the central directory (capped) and infers: `classes.dex` Android, `lib/*/libflutter.so` Flutter, `libhermes.so` React Native. Quick look: `unzip -l a.apk \| head -60`. |
| WASM (`\0asm`) | recon: version, sections, import/export names. Full text needs WABT (`wasm-objdump -x`) if already installed. |
| SQLite | recon: schema via read-only immutable `sqlite3` when present, else header fields. Data rows only on explicit request: `sqlite3 'file:COPY?mode=ro&immutable=1' 'SELECT * FROM t LIMIT 20'`. |
| plist / nib | darwin: `plutil -p F \| head -80`. Linux: `python3 -c 'import plistlib,sys;print(plistlib.load(open(sys.argv[1],"rb")))' F \| head -c 4000`. |
| pcap / HAR | existing captures only: `tshark -r C -q -z conv,tcp \| head -40`; HAR: `jq -r '.log.entries[].request \| .method+" "+.url' F \| head -50`. Do not capture live traffic without owner authorization. |
| Firmware | no bundled unpacker; if `binwalk` is already installed run it on a copy, then route each extracted binary through this table. |
| Website | fetch only with owner approval; analyze saved HTML/JS files as bundles. |
| Running app / runtime | Owner authorization required. Never by default: no attach, debugger, frida, dtrace, `--inspect`, or launching the target. |

## Speed patterns
- Strings, imports and exports first; on a small binary they usually answer "what does it do" with no disassembly.
- For JS go from the native/JS boundary inward: native call, caller, IPC registration, preload/renderer.
- Comparing versions: `ukit intel compare <a> <b>` (inventory diff) before diffing any code.
- Rebuilding a feature: minimal reimplementation, tested against the original's inputs and outputs.
