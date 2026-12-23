//! UKit native core: bounded, deterministic batch operations shared by every
//! transport (today: the `ukit-native` CLI). One implementation per operation —
//! transports only decode a request and encode the response.
//!
//! Protocol v1 operations:
//! - `discover`: enumerate project files (git ls-files, falling back to a
//!   bounded contained walk), stat them, and content-hash them in parallel.
//! - `hash`: content-hash an explicit list of files under a root (one batch).
//! - `grep`: find the lines holding every literal needle in an explicit file list.
//! - `impact` (v1 flat or v2 envelope): candidate-bound impact plan over the
//!   import graph with a persisted content-identity checkpoint.
//! - `mentions`: how often given words occur as whole tokens in given files.
//! - `schedule`: the batches of one test run, from priorities and limits.
//! - `select`: what happens to each test of a plan (runs, a stored pass stands
//!   for it, or unaffected), from the import graph and the evidence store.
//! - `judge`: the counts and the verdict of a finished run.
//! - `strip`: read an explicit file list and return each with comments removed
//!   (string/template/regex literals kept) for the import extractor.

pub mod discover;
pub mod grep;
pub mod hash;
pub mod impact;
pub mod judge;
pub mod mentions;
pub mod protocol;
pub mod schedule;
pub mod select;
pub mod strip;

pub use protocol::{handle_request, handle_request_ctx, PROTOCOL_VERSION};
