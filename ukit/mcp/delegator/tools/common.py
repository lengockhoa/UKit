"""Common utilities for MCP tools."""
import logging
from pathlib import Path
from typing import Dict, Any, Optional
from openai import OpenAI
import openai

logger = logging.getLogger("ukit-delegator")


def call_llm(
    client: OpenAI,
    model: str,
    system_prompt: str,
    user_prompt: str,
    max_tokens: int,
    timeout: int,
) -> str:
    """
    Call LLM with standard error handling.

    Args:
        client: OpenAI client instance
        model: Model name
        system_prompt: System prompt
        user_prompt: User prompt
        max_tokens: Maximum output tokens
        timeout: Timeout in seconds

    Returns:
        Model response text

    Raises:
        TimeoutError: If request times out
        openai.RateLimitError: If rate limit exceeded
        Exception: For other errors
    """
    try:
        response = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            max_tokens=max_tokens,
            timeout=timeout,
        )

        content = response.choices[0].message.content
        # API can return content=None (refusal, empty, tool_calls)
        return content if content is not None else ""

    except openai.APITimeoutError as e:
        raise TimeoutError(f"Request timed out after {timeout}s") from e
    except openai.RateLimitError:
        raise  # Re-raise original — constructor requires response/body args


def call_llm_with_fallback(
    factory,
    router,
    model_key: str,
    system_prompt: str,
    user_prompt: str,
) -> tuple:
    """
    Call LLM with automatic fallback to alternate model on failure.

    Args:
        factory: AIClientFactory instance
        router: Router instance
        model_key: Primary model key
        system_prompt: System prompt
        user_prompt: User prompt

    Returns:
        Tuple of (response_text, actual_model_key_used)

    Raises:
        Exception: If both primary and fallback fail
    """
    # Try primary model
    try:
        client = factory.get_client(model_key)
        model_name = factory.get_model_name(model_key)
        max_tokens = factory.get_max_tokens(model_key)
        timeout = factory.get_timeout(model_key)

        response = call_llm(client, model_name, system_prompt, user_prompt, max_tokens, timeout)
        return response, model_key

    except Exception as primary_error:
        # Try fallback model
        fallback_key = router.get_fallback(model_key)
        if not fallback_key:
            raise primary_error

        logger.warning(
            "Primary model '%s' failed (%s), falling back to '%s'",
            model_key, type(primary_error).__name__, fallback_key
        )

        try:
            client = factory.get_client(fallback_key)
            model_name = factory.get_model_name(fallback_key)
            max_tokens = factory.get_max_tokens(fallback_key)
            timeout = factory.get_timeout(fallback_key)

            response = call_llm(client, model_name, system_prompt, user_prompt, max_tokens, timeout)
            return response, fallback_key

        except Exception:
            # Both failed — raise original error
            raise primary_error


def load_prompt_template(prompts_dir: Path, name: str) -> str:
    """
    Load prompt template from file.

    Args:
        prompts_dir: Directory containing prompt templates
        name: Template name (without .txt extension)

    Returns:
        Prompt template content

    Raises:
        FileNotFoundError: If template not found
    """
    template_path = prompts_dir / f"{name}.txt"

    if not template_path.exists():
        raise FileNotFoundError(f"Prompt template not found: {template_path}")

    with open(template_path, 'r', encoding='utf-8') as f:
        return f.read()


def estimate_tokens(text: str) -> int:
    """
    Roughly estimate token count (4 chars ≈ 1 token).

    Args:
        text: Text to estimate

    Returns:
        Estimated token count
    """
    return len(text) // 4


def truncate_output(text: str, max_tokens: int) -> str:
    """
    Truncate output if it exceeds max tokens.

    Args:
        text: Text to truncate
        max_tokens: Maximum allowed tokens

    Returns:
        Truncated text with warning if truncated
    """
    estimated = estimate_tokens(text)

    if estimated <= max_tokens:
        return text

    # Truncate to max_tokens worth of characters
    max_chars = max_tokens * 4
    truncated = text[:max_chars]

    return (
        f"{truncated}\n\n"
        f"[OUTPUT_TRUNCATED: {estimated} tokens exceeded limit of {max_tokens}]"
    )
