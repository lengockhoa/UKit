---
name: rust
description: Rust/Cargo workflow for UKit tasks. Use when editing .rs files, Cargo.toml/Cargo.lock, rust-toolchain, or running cargo check/test/clippy/fmt, picking crate targets and features, or inspecting Rust sources.
enabledByDefault: true
---

# Rust

Use the project's own toolchain and manifests; never assume. Commands below match what UKit's verification plan (`verification-plan.mjs` `deriveCargoCommands`) emits, so run those first.

## Cargo workflow

| Step | Command |
|------|---------|
| Type check (fast) | `cargo check` |
| Tests | `cargo test` |
| Lint | `cargo clippy -- -D warnings` (only if the project already lints with clippy) |
| Format | `cargo fmt --check` (apply `cargo fmt` only to files you changed) |

- Committed `Cargo.lock` -> add `--locked` to every command so dependencies are never silently re-resolved.
- Honor `rust-toolchain` / `rust-toolchain.toml`: rustup applies it only when cargo runs inside its directory. For a nested crate run from the repo root, pin the channel: `cargo +<channel> ...`.
- Workspace: scope to the edited crate with `-p <crate>`; add `--test <name>` for `tests/<name>.rs`, or a test-name filter for `src/<stem>.rs`.
- No root `Cargo.toml` (crate nested in a mixed repo): `--manifest-path <dir>/Cargo.toml`.
- Features: code gated by `cfg(feature = "x")` is tested with exactly its declared features (`cargo test --features x -p <crate>`). Never assume `--all-features`: it can enable mutually exclusive or heavy features. Only features listed in the crate's `[features]` count.
- Profile: `cargo test` runs the dev profile (`debug_assertions` on). Code gated by `cfg(debug_assertions)` also gets a `cargo test --release` run.
- Prefer the narrow command first; run the broad `cargo test` only for risky/shared changes.

## Target discovery

- Crates, targets, features: `cargo metadata --format-version 1 --no-deps` (parse JSON; `packages[].targets`, `packages[].features`).
- Installed compile targets: `rustup target list --installed`. Cross-compile (`--target <triple>`) only for a listed one; if missing, report it, do not install silently.

## Source inspection

- Start with grep / the UKit outline to locate symbols; read the code before changing it.
- Use `cargo metadata`, `cargo tree` (dependency/feature questions, `-i <crate>` for reverse deps), rust-analyzer, or tree-sitter only when installed and they add precision (e.g. trait impls, macro-generated items). Check availability first (`command -v`), and fall back to grep/outline when absent.
- `cargo expand` and similar are optional; never require them.

## Review and compatibility

- Review Rust diffs for public API and semver compatibility: changed `pub` items, trait bounds, enum variants (`#[non_exhaustive]`), MSRV (`rust-version`) and feature flags. Run `cargo clippy` / `cargo fmt --check` only if the project already uses them.
- A changed `Cargo.toml` dependency or edition needs a `Cargo.lock` / `--locked` check and a note on the compatibility impact.
- External effects (`cargo publish`, `cargo yank`, tagging, pushing) are never run from this skill: they go through the existing UKit release authority path (release playbook, owner gate and registry proof). A skill result is never a release receipt.
