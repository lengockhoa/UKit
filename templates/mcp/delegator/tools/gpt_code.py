"""GPT code generation - reasoning-heavy code using GPT-5.2."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.conventions import get_conventions_for_language
from core.sanitizer import sanitize_error
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def gpt_code(
    task: str,
    language: str,
    context: str = "",
    example_code: str = "",
    config: dict = None,
    prompts_dir: Path = None,
    conventions_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """
    Generate code using GPT-5.2 for reasoning-heavy tasks.

    Threshold: > 40 lines initially, > 20 lines after stable
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    # Use provided singletons or create new (backward compatible)
    if factory is None:
        factory = AIClientFactory(config)
    if router is None:
        router = Router(config)
    if tracker is None:
        tracker = TokenTracker()

    model_key = None
    try:
        # Route to model
        model_key = router.route('gpt_code')
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'gpt_code')

        # Auto-inject conventions
        conventions = ""
        if conventions_dir:
            conventions = get_conventions_for_language(language, conventions_dir)

        if conventions:
            template = f"{template}\n\nPROJECT CONVENTIONS:\n{conventions}"

        # Build user prompt
        user_prompt = f"Language: {language}\n\nTask: {task}\n"

        if context:
            user_prompt += f"\nContext (types/interfaces only):\n{context}\n"

        if example_code:
            user_prompt += f"\nExample for style matching:\n{example_code}\n"

        user_prompt += "\nGenerate production-ready code only. No explanations."

        # Call with automatic fallback
        response, actual_model = call_llm_with_fallback(
            factory=factory,
            router=router,
            model_key=model_key,
            system_prompt=template,
            user_prompt=user_prompt,
        )

        # Clean response (remove markdown code blocks if present)
        cleaned = _clean_code_output(response, language)

        # Truncate if needed
        cleaned = truncate_output(cleaned, config['safety']['max_output_tokens'])

        # Track success
        tracker.track(
            tool='gpt_code',
            model=actual_model,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(cleaned)
        )

        return cleaned

    except TimeoutError:
        tracker.track('gpt_code', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Code generation timed out. Implement manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('gpt_code', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Implement manually."


def _clean_code_output(response: str, language: str) -> str:
    """Remove markdown code blocks if present."""
    lines = response.split('\n')

    # Check if wrapped in code blocks
    if lines[0].strip().startswith('```'):
        # Remove first line
        lines = lines[1:]

        # Remove last line if it's closing backticks
        if lines and lines[-1].strip() == '```':
            lines = lines[:-1]

    return '\n'.join(lines)
