//! UKit native core: bounded, deterministic batch operations shared by every
//! transport (today: the `ukit-native` CLI). One implementation per operation —
//! transports only decode a request and encode the response.
//!
//! Protocol v1 operations:
//! - `discover`: enumerate project files (git ls-files, falling back to a
//!   bounded contained walk), stat them, and content-hash them in parallel.
//! - `hash`: content-hash an explicit list of files under a root (one batch).
//! - `grep`: find the lines holding every literal needle in an explicit file list.
//! - `strip`: read an explicit file list and return each with comments removed
//!   (string/template/regex literals kept) for the import extractor.

pub mod discover;
pub mod grep;
pub mod hash;
pub mod protocol;
pub mod strip;

pub use protocol::{handle_request, PROTOCOL_VERSION};
