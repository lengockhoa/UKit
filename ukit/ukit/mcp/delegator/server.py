#!/usr/bin/env python3
"""
UKit Multi-Model Delegator MCP Server

FastMCP server that delegates tasks to different AI models:
- Claude: Orchestration, file I/O, testing, multi-file changes
- GPT-5.2: Code generation, reasoning, review, debugging
- Codex-mini: Simple CRUD code, boilerplate
- GLM-4.7: Planning, documentation (text only)

Features:
- Auto-inject project conventions
- SQL validation
- Image guard for non-vision models
- Rate limiting (singleton — persists across calls)
- Graceful error handling with fallback model support
- Token tracking
"""

from pathlib import Path
from mcp.server.fastmcp import FastMCP

# Initialize FastMCP server
mcp = FastMCP("ukit-delegator")

# Paths
SERVER_DIR = Path(__file__).parent
PROMPTS_DIR = SERVER_DIR / "prompts"
CONVENTIONS_DIR = SERVER_DIR / "conventions"
CONFIG_PATH = SERVER_DIR / "config.yaml"
ENV_PATH = SERVER_DIR.parent.parent / ".env"

# Load configuration
from core.config import load_config

try:
    config = load_config(str(CONFIG_PATH), str(ENV_PATH))
except Exception as e:
    print(f"ERROR: Failed to load configuration: {e}")
    print("Make sure .env file exists and config.yaml is valid.")
    exit(1)

# Singleton instances — shared across all tool calls
# This fixes rate limiting (Router state persists) and avoids recreating clients
from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker

_factory = AIClientFactory(config)
_router = Router(config)
_tracker = TokenTracker()


# Register tools
@mcp.tool()
def mcp_health() -> str:
    """Check health status of all MCP models."""
    from tools.mcp_health import mcp_health as check_health
    return check_health(config, factory=_factory)


@mcp.tool()
def plan(task: str, context: str = "", constraints: str = "") -> str:
    """
    Generate implementation plan using GLM-4.7.

    Use for: Standard/Complex tasks (NOT trivial/simple)

    Args:
        task: Task description
        context: Optional project context (TEXT ONLY, < 200 tokens)
        constraints: Optional constraints

    Returns:
        Implementation plan compatible with executing-plans workflow
    """
    from tools.plan import plan as generate_plan
    return generate_plan(task, context, constraints, config, PROMPTS_DIR,
                         factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def validate_plan(plan: str, original_task: str) -> str:
    """
    Validate plan quality using GPT-5.2.

    Use: Only for plans with > 3 tasks

    Args:
        plan: Plan to validate
        original_task: Original task description

    Returns:
        Validation result with issues and improvements
    """
    from tools.validate_plan import validate_plan as validate
    return validate(plan, original_task, config, PROMPTS_DIR,
                    factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def gpt_code(
    task: str,
    language: str,
    context: str = "",
    example_code: str = ""
) -> str:
    """
    Generate code using GPT-5.2 for reasoning-heavy tasks.

    Threshold: > 40 lines initially, > 20 lines after stable
    Conventions: Auto-injected

    Args:
        task: Code generation task
        language: typescript | javascript | sql | python | html | css
        context: Optional context (types/interfaces only, < 200 tokens)
        example_code: Optional example for style matching (~50 tokens)

    Returns:
        Production-ready code
    """
    from tools.gpt_code import gpt_code as generate_code
    return generate_code(task, language, context, example_code, config, PROMPTS_DIR, CONVENTIONS_DIR,
                         factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def gpt_reason(question: str, context: str = "", mode: str = "analyze") -> str:
    """
    Use GPT-5.2 for reasoning, debugging, analysis.

    Args:
        question: Question or problem to analyze
        context: Optional context (< 200 tokens)
        mode: debug | compare | analyze | explain

    Returns:
        Structured analysis with recommendations
    """
    from tools.gpt_reason import gpt_reason as reason
    return reason(question, context, mode, config, PROMPTS_DIR,
                  factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def codex_code(task: str, language: str, context: str = "") -> str:
    """
    Generate simple code using Codex.

    Use for: CRUD, boilerplate, utilities < 50 lines
    Conventions: Auto-injected

    Args:
        task: Code generation task
        language: typescript | javascript | sql | python | html | css
        context: Optional context (< 200 tokens)

    Returns:
        Simple production code
    """
    from tools.codex_code import codex_code as generate_simple_code
    return generate_simple_code(task, language, context, config, PROMPTS_DIR, CONVENTIONS_DIR,
                                factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def batch_code(tasks_json: str, shared_context: str = "") -> str:
    """
    Generate code for multiple related tasks in one call.

    Use for: 2+ related code tasks
    Implementation: 1 API call (avoids rate limits)

    Args:
        tasks_json: JSON array: [{"task": "...", "language": "...", "context": "..."}, ...]
        shared_context: Optional shared context

    Returns:
        Code blocks separated by ---SEPARATOR---
    """
    from tools.batch_code import batch_code as batch_generate
    return batch_generate(tasks_json, shared_context, config, PROMPTS_DIR, CONVENTIONS_DIR,
                          factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def draft_sql(requirement: str, schema_info: str = "", complexity: str = "") -> str:
    """
    Generate PostgreSQL query with validation.

    Conventions: Auto-injected (FULL project SQL conventions)
    Validation: Server-side check for banned types and patterns

    Args:
        requirement: SQL requirement
        schema_info: Table and column names only
        complexity: Optional: simple | medium | complex

    Returns:
        SQL query + validation warnings (if any)
    """
    from tools.draft_sql import draft_sql as generate_sql
    return generate_sql(requirement, schema_info, complexity, config, PROMPTS_DIR, CONVENTIONS_DIR,
                        factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def write_doc(doc_type: str, content_brief: str, language: str = "en") -> str:
    """
    Generate documentation using GLM-4.7.

    Model: TEXT ONLY (no images)

    Args:
        doc_type: readme | api_doc | tech_spec | changelog
        content_brief: Brief description (TEXT ONLY)
        language: vi | en

    Returns:
        Formatted documentation
    """
    from tools.write_doc import write_doc as write
    return write(doc_type, content_brief, language, config, PROMPTS_DIR,
                 factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def review_code(code: str, language: str, focus_areas: str = "all") -> str:
    """
    Review code using GPT-5.2.

    Args:
        code: Code to review
        language: Programming language
        focus_areas: security | performance | readability | all

    Returns:
        Review: CRITICAL/WARNING/SUGGESTION or "PASS"
    """
    from tools.review_code import review_code as review
    return review(code, language, focus_areas, config, PROMPTS_DIR,
                  factory=_factory, router=_router, tracker=_tracker)


@mcp.tool()
def brainstorm(idea: str, project_context: str = "", constraints: str = "") -> str:
    """
    Brainstorm ideas and approaches using GPT-5.2.

    Use for: /ukit:brainstorm delegate

    Args:
        idea: Idea or problem to brainstorm
        project_context: Optional project summary
        constraints: Optional constraints

    Returns:
        3 approaches + recommendation + milestone + next step
    """
    from tools.brainstorm import brainstorm as think
    return think(idea, project_context, constraints, config, PROMPTS_DIR,
                 factory=_factory, router=_router, tracker=_tracker)


if __name__ == "__main__":
    # Run the MCP server
    mcp.run()
