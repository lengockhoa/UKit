"""Draft SQL - PostgreSQL query generation with validation."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.conventions import get_conventions_for_language
from core.sql_validator import validate_sql, format_validation_output
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens, truncate_output


def draft_sql(
    requirement: str,
    schema_info: str = "",
    complexity: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    conventions_dir: Path = None
) -> str:
    """
    Generate PostgreSQL query with automatic conventions injection and validation.

    Args:
        requirement: SQL requirement description
        schema_info: Table and column names only
        complexity: Optional: simple | medium | complex (auto-detected if not set)

    Returns:
        SQL query + validation warnings (if any)
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Auto-detect complexity if not provided
        if not complexity:
            complexity = router.estimate_complexity(requirement)

        # Route to appropriate model
        model_key = router.route('draft_sql', complexity)
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'draft_sql')

        # Auto-inject FULL SQL conventions
        sql_conventions = ""
        if conventions_dir:
            sql_conventions = get_conventions_for_language('sql', conventions_dir)

        if sql_conventions:
            template = f"{template}\n\nSTRICT SQL CONVENTIONS (MUST FOLLOW):\n{sql_conventions}"

        # Build user prompt
        user_prompt = f"Requirement: {requirement}\n"

        if schema_info:
            user_prompt += f"\nSchema Info:\n{schema_info}\n"

        user_prompt += "\nGenerate PostgreSQL query following the conventions strictly."

        # Get client and call
        client = factory.get_client(model_key)
        model_name = factory.get_model_name(model_key)
        max_tokens = factory.get_max_tokens(model_key)
        timeout = factory.get_timeout(model_key)

        response = call_llm(
            client=client,
            model=model_name,
            system_prompt=template,
            user_prompt=user_prompt,
            max_tokens=max_tokens,
            timeout=timeout
        )

        # Clean code blocks if present
        from tools.gpt_code import _clean_code_output
        sql = _clean_code_output(response, 'sql')

        # Validate SQL against conventions
        if config['safety'].get('sql_validation', True):
            validation = validate_sql(sql)
            sql = format_validation_output(sql, validation)

        # Truncate if needed
        sql = truncate_output(sql, config['safety']['max_output_tokens'])

        # Track success
        tracker.track(
            tool='draft_sql',
            model=model_key,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(sql)
        )

        return sql

    except TimeoutError:
        tracker.track('draft_sql', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] SQL generation timed out. Write manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('draft_sql', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Write manually."
