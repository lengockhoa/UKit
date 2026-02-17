#!/usr/bin/env python3
"""
Basic validation tests for MCP delegator server.

Run these tests after setup to verify everything works:
  pytest mcp/delegator/tests/test_mcp_server.py -v
"""

import sys
from pathlib import Path

# Add parent directory to path
sys.path.insert(0, str(Path(__file__).parent.parent))


def test_imports():
    """Test all core modules can be imported."""
    from core import config, clients, router, conventions, sql_validator, sanitizer, tracker
    from tools import common, plan, gpt_code, draft_sql, mcp_health


def test_sanitizer():
    """Test API key sanitization."""
    from core.sanitizer import sanitize_error

    # Use 20+ char keys to match the sanitizer's minimum length threshold
    assert "[REDACTED_API_KEY]" in sanitize_error(Exception("Error: sk-abcdefghij1234567890xyz"))
    assert "[REDACTED_API_KEY]" in sanitize_error(Exception("Bearer abcdefghijklmnopqrstuvwxyz"))
    assert "[REDACTED_API_KEY]" in sanitize_error(Exception("api_key=abcdefghijklmnopqrstuvwxyz"))
    assert sanitize_error(Exception("Normal error message")) == "Normal error message"


def test_sql_validator():
    """Test SQL validation against conventions."""
    from core.sql_validator import validate_sql

    result = validate_sql("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)")
    assert not result["valid"], "Should detect convention violations"
    assert len(result["warnings"]) > 0, "Should have warnings for banned types"


def test_conventions_loader():
    """Test conventions can be loaded from files."""
    from core.conventions import ConventionsLoader

    conventions_dir = Path(__file__).parent.parent / "conventions"
    loader = ConventionsLoader(conventions_dir)
    sql_conventions = loader.load("sql")

    assert "VARCHAR" in sql_conventions, "SQL conventions should reference VARCHAR"
    assert "NUMERIC" in sql_conventions, "SQL conventions should reference NUMERIC"


def test_router():
    """Test router routing logic."""
    from core.router import Router

    config = {
        "models": {
            "gpt52": {"supports_image": True},
            "glm": {"supports_image": False},
        },
        "routing": {
            "plan": "glm",
            "gpt_code": "gpt52",
            "draft_sql": {"simple": "codex", "complex": "gpt52"},
        },
        "fallback": {
            "glm": "gpt52",
        },
        "safety": {
            "image_guard": True,
            "rate_limit_per_minute": 10,
        }
    }

    router = Router(config)

    assert router.route("plan") == "glm", "Basic routing should work"
    assert router.route("draft_sql", "simple") == "codex", "Multi-level routing should work"

    try:
        router.check_image_guard("glm", "data:image/png;base64,iVBORw0KGgo")
        assert False, "Image guard should have raised ValueError"
    except ValueError as e:
        assert "IMAGE_GUARD" in str(e), "Image guard error message should contain IMAGE_GUARD"


def test_token_tracker():
    """Test token tracking."""
    from core.tracker import TokenTracker
    import tempfile

    with tempfile.TemporaryDirectory() as tmpdir:
        tracker = TokenTracker(Path(tmpdir))

        tracker.track("test_tool", "gpt52", True, 100, 50)
        tracker.track("test_tool", "gpt52", True, 120, 60)
        tracker.track("test_tool", "gpt52", False, 100, 0, "timeout")

        stats = tracker.get_stats("test_tool")

        assert stats["total_calls"] == 3, f"Expected 3 calls, got {stats['total_calls']}"
        assert stats["total_tokens"] == 430, f"Expected 430 tokens, got {stats['total_tokens']}"


def main():
    """Run all tests standalone (without pytest)."""
    import traceback

    tests = [
        test_imports,
        test_sanitizer,
        test_sql_validator,
        test_conventions_loader,
        test_router,
        test_token_tracker,
    ]

    print("=" * 50)
    print("MCP Delegator Server Validation Tests")
    print("=" * 50)

    passed = 0
    failed = 0

    for test in tests:
        print(f"\nRunning {test.__name__}...")
        try:
            test()
            print(f"  ✓ {test.__name__} passed")
            passed += 1
        except Exception as e:
            print(f"  ✗ {test.__name__} failed: {e}")
            traceback.print_exc()
            failed += 1

    print("\n" + "=" * 50)
    print(f"Results: {passed} passed, {failed} failed")
    print("=" * 50)

    if failed == 0:
        print("\n✓ All tests passed! MCP server is ready to use.")
        return 0
    else:
        print(f"\n✗ {failed} test(s) failed. Review errors above.")
        return 1


if __name__ == "__main__":
    exit(main())
