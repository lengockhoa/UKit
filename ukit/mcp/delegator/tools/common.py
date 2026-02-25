"""Common utilities for MCP tools."""
from pathlib import Path
from typing import Dict, Any, Optional
from openai import OpenAI
import openai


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

        return response.choices[0].message.content

    except openai.APITimeoutError as e:
        raise TimeoutError(f"Request timed out after {timeout}s") from e
    except openai.RateLimitError as e:
        raise openai.RateLimitError("Rate limit exceeded") from e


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
