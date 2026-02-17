"""Code review - using GPT-5.2."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens, truncate_output


def review_code(
    code: str,
    language: str,
    focus_areas: str = "all",
    config: dict = None,
    prompts_dir: Path = None
) -> str:
    """
    Review code for issues using GPT-5.2.

    Args:
        code: Code to review
        language: Programming language
        focus_areas: security | performance | readability | all

    Returns:
        Review with CRITICAL/WARNING/SUGGESTION or "PASS" if clean
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    valid_focus = ['security', 'performance', 'readability', 'all']
    if focus_areas not in valid_focus:
        return f"[MCP_ERROR] Invalid focus_areas. Use: {', '.join(valid_focus)}"

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Route to model
        model_key = router.route('review_code')
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'review_code')

        # Add focus area instructions
        focus_instructions = {
            'security': "Focus on security vulnerabilities: injection, XSS, auth bypass, data exposure, etc.",
            'performance': "Focus on performance issues: inefficient algorithms, memory leaks, blocking operations, etc.",
            'readability': "Focus on code quality: naming, structure, complexity, maintainability, etc.",
            'all': "Review all aspects: security, performance, readability, correctness, best practices."
        }

        template = f"{template}\n\nFocus: {focus_areas.upper()}\n{focus_instructions[focus_areas]}"

        template += (
            "\n\nOutput format:\n"
            "- If code is clean: Output 'PASS'\n"
            "- If issues found: List as CRITICAL/WARNING/SUGGESTION with line numbers and fix suggestions"
        )

        # Build user prompt
        user_prompt = f"Language: {language}\n\nCode to review:\n```{language}\n{code}\n```"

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

        # Truncate if needed
        response = truncate_output(response, config['safety']['max_output_tokens'])

        # Track success
        tracker.track(
            tool='review_code',
            model=model_key,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )

        return response

    except TimeoutError:
        tracker.track('review_code', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] Code review timed out. Review manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('review_code', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Review manually."
