"""Token usage tracking - metadata only, no sensitive data logged."""
import fcntl
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


# Max log file size before rotation (5 MB)
MAX_LOG_SIZE = 5 * 1024 * 1024


class TokenTracker:
    """Track token usage metadata without logging sensitive information."""

    def __init__(self, data_dir: Optional[Path] = None):
        """Initialize tracker with optional data directory."""
        self.data_dir = data_dir or Path(__file__).parent.parent / "data"
        self.data_dir.mkdir(exist_ok=True)
        self.log_file = self.data_dir / "token_usage.jsonl"

    def track(
        self,
        tool: str,
        model: str,
        success: bool,
        input_tokens: int = 0,
        output_tokens: int = 0,
        error: Optional[str] = None
    ):
        """
        Track a tool invocation.

        Args:
            tool: Tool name (e.g., "gpt_code", "draft_sql")
            model: Model used (e.g., "gpt-5.2", "codex")
            success: Whether the call succeeded
            input_tokens: Estimated input tokens
            output_tokens: Estimated output tokens
            error: Error type if failed (sanitized)
        """
        entry = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "tool": tool,
            "model": model,
            "success": success,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": input_tokens + output_tokens,
        }

        if error:
            entry["error_type"] = error

        # Rotate log if too large
        self._rotate_if_needed()

        # Append to JSONL file with file lock for concurrent safety
        try:
            with open(self.log_file, 'a') as f:
                fcntl.flock(f, fcntl.LOCK_EX)
                try:
                    f.write(json.dumps(entry) + '\n')
                finally:
                    fcntl.flock(f, fcntl.LOCK_UN)
        except OSError:
            # Don't let tracking failures break tool execution
            pass

    def _rotate_if_needed(self):
        """Rotate log file if it exceeds MAX_LOG_SIZE."""
        try:
            if self.log_file.exists() and self.log_file.stat().st_size > MAX_LOG_SIZE:
                rotated = self.data_dir / "token_usage.old.jsonl"
                # Keep only one rotated file (overwrite old rotation)
                if rotated.exists():
                    rotated.unlink()
                self.log_file.rename(rotated)
        except OSError:
            pass

    def get_stats(self, tool: Optional[str] = None) -> dict:
        """
        Get usage statistics.

        Args:
            tool: Optional tool name to filter by

        Returns:
            Dictionary with usage statistics
        """
        if not self.log_file.exists():
            return {"total_calls": 0, "total_tokens": 0}

        total_calls = 0
        total_tokens = 0
        success_count = 0

        with open(self.log_file, 'r') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    entry = json.loads(line)
                except json.JSONDecodeError:
                    continue  # Skip corrupted lines

                if tool and entry.get("tool") != tool:
                    continue

                total_calls += 1
                total_tokens += entry.get("total_tokens", 0)
                if entry.get("success"):
                    success_count += 1

        return {
            "total_calls": total_calls,
            "total_tokens": total_tokens,
            "success_rate": success_count / total_calls if total_calls > 0 else 0
        }
