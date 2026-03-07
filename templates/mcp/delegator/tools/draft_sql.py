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
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def draft_sql(
    requirement: str,
    schema_info: str = "",
    complexity: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    conventions_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """Generate PostgreSQL query with automatic conventions injection and validation."""
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    if factory is None:
        factory = AIClientFactory(config)
    if router is None:
        router = Router(config)
    if tracker is None:
        tracker = TokenTracker()

    model_key = None
    try:
        if not complexity:
            complexity = router.estimate_complexity(requirement)

        model_key = router.route('draft_sql', complexity)
        router.check_rate_limit(model_key)

        template = load_prompt_template(prompts_dir, 'draft_sql')

        sql_conventions = ""
        if conventions_dir:
            sql_conventions = get_conventions_for_language('sql', conventions_dir)

        if sql_conventions:
            template = f"{template}\n\nSTRICT SQL CONVENTIONS (MUST FOLLOW):\n{sql_conventions}"

        user_prompt = f"Requirement: {requirement}\n"
        if schema_info:
            user_prompt += f"\nSchema Info:\n{schema_info}\n"
        user_prompt += "\nGenerate PostgreSQL query following the conventions strictly."

        response, actual_model = call_llm_with_fallback(
            factory=factory, router=router, model_key=model_key,
            system_prompt=template, user_prompt=user_prompt,
        )

        from tools.gpt_code import _clean_code_output
        sql = _clean_code_output(response, 'sql')

        if config['safety'].get('sql_validation', True):
            validation = validate_sql(sql)
            sql = format_validation_output(sql, validation)

        sql = truncate_output(sql, config['safety']['max_output_tokens'])

        tracker.track(
            tool='draft_sql', model=actual_model, success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(sql)
        )
        return sql

    except TimeoutError:
        tracker.track('draft_sql', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] SQL generation timed out. Write manually."
    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('draft_sql', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Write manually."
