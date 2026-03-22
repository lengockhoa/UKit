"""Code review - using GPT-5.2."""
from pathlib import Path

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm_with_fallback, load_prompt_template, estimate_tokens, truncate_output


def review_code(
    code: str,
    language: str,
    focus_areas: str = "all",
    config: dict = None,
    prompts_dir: Path = None,
    factory: AIClientFactory = None,
    router: Router = None,
    tracker: TokenTracker = None,
) -> str:
    """Review code for issues using GPT-5.2."""
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    valid_focus = ['security', 'performance', 'readability', 'all']
    if focus_areas not in valid_focus:
        return f"[MCP_ERROR] Invalid focus_areas. Use: {', '.join(valid_focus)}"

    # Size guard — reject excessively large code blocks (> ~500 lines / ~2000 tokens)
    estimated_code_tokens = estimate_tokens(code)
    if estimated_code_tokens > 2000:
        return (
            f"[MCP_ERROR] Code too large for MCP review ({estimated_code_tokens} estimated tokens). "
            "Send only the relevant section (< 500 lines). Review the full file manually."
        )

    if factory is None:
        factory = AIClientFactory(config)
    if router is None:
        router = Router(config)
    if tracker is None:
        tracker = TokenTracker()

    model_key = None
    try:
        model_key = router.route('review_code')
        router.check_rate_limit(model_key)

        template = load_prompt_template(prompts_dir, 'review_code')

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

        user_prompt = f"Language: {language}\n\nCode to review:\n```{language}\n{code}\n```"

        response, actual_model = call_llm_with_fallback(
            factory=factory, router=router, model_key=model_key,
            system_prompt=template, user_prompt=user_prompt,
        )

        response = truncate_output(response, config['safety']['max_output_tokens'])

        tracker.track(
            tool='review_code', model=actual_model, success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )
        return response

    except TimeoutError:
        tracker.track('review_code', model_key or 'unknown', False, error="timeout")
        return "[MCP_TIMEOUT] Code review timed out. Review manually."
    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('review_code', model_key or 'unknown', False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Review manually."
