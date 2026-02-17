"""GPT reasoning - debug, compare, analyze, explain using GPT-5.2."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent))

from core.clients import AIClientFactory
from core.router import Router
from core.tracker import TokenTracker
from core.sanitizer import sanitize_error
from tools.common import call_llm, load_prompt_template, estimate_tokens, truncate_output


def gpt_reason(
    question: str,
    context: str = "",
    mode: str = "analyze",
    config: dict = None,
    prompts_dir: Path = None
) -> str:
    """
    Use GPT-5.2 for reasoning, debugging, analysis.

    Args:
        question: Question or problem to analyze
        context: Optional context (< 200 tokens)
        mode: debug | compare | analyze | explain

    Returns:
        Structured analysis + recommendations
    """
    if config is None or prompts_dir is None:
        return "[MCP_ERROR] Configuration not provided."

    if mode not in ['debug', 'compare', 'analyze', 'explain']:
        return f"[MCP_ERROR] Invalid mode: {mode}. Use: debug, compare, analyze, or explain."

    tracker = TokenTracker()
    factory = AIClientFactory(config)
    router = Router(config)
    model_key = 'unknown'

    try:
        # Route to model
        model_key = router.route('gpt_reason')
        router.check_rate_limit(model_key)

        # Load prompt template
        template = load_prompt_template(prompts_dir, 'gpt_reason')

        # Modify template based on mode
        mode_instructions = {
            'debug': "Focus on identifying root cause and providing specific fix recommendations.",
            'compare': "Compare options systematically. List pros/cons and provide clear recommendation.",
            'analyze': "Provide structured analysis with findings and implications.",
            'explain': "Explain the concept clearly with examples if helpful."
        }

        template = f"{template}\n\nMode: {mode.upper()}\n{mode_instructions[mode]}"

        # Build user prompt
        user_prompt = f"{question}\n"

        if context:
            user_prompt += f"\nContext:\n{context}\n"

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
            tool='gpt_reason',
            model=model_key,
            success=True,
            input_tokens=estimate_tokens(template + user_prompt),
            output_tokens=estimate_tokens(response)
        )

        return response

    except TimeoutError:
        tracker.track('gpt_reason', model_key, False, error="timeout")
        return "[MCP_TIMEOUT] Reasoning timed out. Analyze manually."

    except Exception as e:
        error_msg = sanitize_error(e)
        tracker.track('gpt_reason', model_key, False, error=error_msg)
        return f"[MCP_ERROR] {error_msg}. Analyze manually."
