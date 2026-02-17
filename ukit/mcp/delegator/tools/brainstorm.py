"""Brainstorm - product thinking using GPT-5.2."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens, truncate_output


def brainstorm(
    idea: str,
    project_context: str = "",
    constraints: str = "",
    config: dict = None,
    prompts_dir: Path = None
) -> str:
    """
    Brainstorm ideas and approaches using GPT-5.2.

    Use for: /ukit:brainstorm delegate

    Args:
        idea: Idea or problem to brainstorm
        project_context: Optional project summary from MEMORY.md/PROJECT.md
        constraints: Optional constraints

    Returns:
        3 approaches + recommendation + first milestone + next step
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Route to model
        model_key = router.route('brainstorm')
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'brainstorm')

        # Build user prompt
        user_prompt = f"Idea/Problem:\n{idea}\n"

        if project_context:
            user_prompt += f"\nProject Context:\n{project_context}\n"

        if constraints:
            user_prompt += f"\nConstraints:\n{constraints}\n"

        user_prompt += (
            "\n\nProvide:\n"
            "1. Three distinct approaches (pros/cons)\n"
            "2. Clear recommendation with reasoning\n"
            "3. First milestone to validate approach\n"
            "4. Immediate next step\n"
        )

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
            tool='brainstorm',
            model=model_key,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )

        return response

    except TimeoutError:
        tracker.track('brainstorm', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] Brainstorm timed out. Think through manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('brainstorm', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Think through manually."
