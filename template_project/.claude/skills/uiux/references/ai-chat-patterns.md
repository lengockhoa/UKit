# AI chat, cowork and agent interfaces

For chat, copilot, cowork and agent UIs where output streams, work runs long, and the system may act on the user's behalf. Operate mode: trust, control and recoverability matter more than flourish. Combine with `accessibility.md` (live regions) and `interaction-motion.md`.

## Message list and streaming
- Stream text into the message in place; reserve layout so it grows downward without moving earlier content. Render markdown incrementally and tolerate half-finished syntax (open code fence, partial table) without flicker.
- Distinguish speaker by alignment/label and an accessible name, not colour alone. Keep a stable message identity for retries and citations.
- A visible "working" state before the first token (typing indicator or step label). Do not show a spinner forever: after about 10s show what is happening or offer cancel.
- Announce to assistive tech once per completed message or milestone via a polite live region, not per token.
- Code blocks: language label, copy button with confirmation, horizontal scroll rather than wrapping, preserve whitespace.
- Long messages: no truncation of the answer itself; collapse only secondary material (tool logs, long quoted context) with a clear expander.

## Scroll anchoring
- If the user is at the bottom, follow the stream. If they scroll up, stop following and show a "Jump to latest" control (with a new-content cue); never yank them back.
- Preserve position when older history loads above. Restore position on revisit.
- The composer stays visible; on mobile account for the on-screen keyboard and safe areas (`dvh`, not `vh`).

## Stop, retry, regenerate
- A Stop control appears the moment generation starts, in the composer's place or beside it, reachable by keyboard (and Escape where it does not conflict). Stopping keeps the partial output and marks it as stopped.
- Retry on failed messages preserves the original input. Regenerate keeps previous versions reachable (version switcher) instead of destroying them.
- Edit-and-resend on user messages makes clear that later turns will be replaced or branched.

## Tool and activity timeline
- Show what the agent is doing as a compact timeline of steps: name, target, status (queued, running, done, failed, skipped), duration. Collapsed by default to one line summary while running; expandable for detail (inputs, outputs, logs).
- Failure on a step shows the cause and the options (retry step, skip, stop), not just a red icon.
- Group repeated low-level steps; keep the user-relevant ones prominent (files changed, commands run, pages visited).
- Status uses icon plus text, and a live region announces significant changes.

## Approval gates
- Before side effects the user did not explicitly ask for (writes, deletes, sends, purchases, external calls), show a request: what will happen, to which target, why, and what is reversible. Actions: Approve, Deny, optionally "Approve for this session" with scope stated.
- Default focus on the safe option for destructive requests. Pending approvals remain visible and block only the dependent step; unrelated work may continue.
- Record the decision in the timeline. Timeouts never auto-approve.
- Never present an approval as already given; never hide that an action needs one.

## Progress for long runs
- Determinate progress when countable ("12 of 40 files"), step list when sequential, elapsed time otherwise. Let the user leave and return: runs continue, state restores, completion produces a notification or marker.
- Show queued/pending work, allow cancelling the whole run or individual steps, and say what cancelling does to partial results.
- Resume after refresh or disconnect: reconnect state is visible ("Reconnecting...") and does not duplicate messages.

## Error recovery
- Distinguish network, rate-limit, permission, model/tool failure, and user-fixable input; each has its own message and next action.
- Keep the conversation and draft intact. Offer retry, copy details, and a way to continue with a shorter or different request. Do not blame the user; do not hide partial results.

## Citations and sources
Inline markers linked to a source list with title and origin; open without losing the chat position; say plainly when an answer has no sources or when sources could not be fetched. Never fabricate a citation to look credible.

## Composer
- Multiline textarea that grows to a cap then scrolls; Enter sends and Shift+Enter inserts a newline (or the reverse, but be consistent and show a hint); never submit while an IME composition is active (important for Vietnamese, Japanese, Chinese input).
- Keep the draft per conversation across navigation and reload. Disable send when empty or when blocked, with the reason available.
- Attachments: show name, size, type, progress, remove control; validate type and size before upload and say why a file is rejected.
- Slash commands and mentions: a listbox with arrow navigation, Enter to choose, Escape to dismiss, proper ARIA combobox semantics.
- Never clear the input before the send is accepted.

## Keyboard
Focus returns to the composer after sending and after closing a panel; shortcuts documented in a help overlay and never the only route; message actions (copy, retry, edit) reachable by Tab; timeline expanders operable with Enter/Space.

## Privacy and trust cues
Mark what is AI-generated, what is user-supplied, and what the system executed. Do not display secrets from tool output; mask tokens and keys. Make data-sharing or external-send actions explicit.

## States to design
Empty conversation (suggestions grounded in the product), loading history, streaming, stopped, failed, rate-limited, offline, awaiting approval, running tool, completed, long-running in background, permission denied, context-limit reached.
