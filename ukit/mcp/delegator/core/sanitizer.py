"""API key leak prevention - strips sensitive information from error messages and logs."""
import re
from typing import Any


def sanitize_error(error: Any) -> str:
    """
    Sanitize error messages to prevent API key leakage.

    Args:
        error: Exception or error object

    Returns:
        Sanitized error message safe for logging/returning
    """
    error_str = str(error)

    # Pattern to match potential API keys (alphanumeric strings 20+ chars)
    # Common patterns: sk-..., Bearer ..., etc.
    patterns = [
        r'sk-[a-zA-Z0-9]{20,}',  # OpenAI-style keys
        r'Bearer [a-zA-Z0-9\-_]{20,}',  # Bearer tokens
        r'api[_-]?key["\']?\s*[:=]\s*["\']?([a-zA-Z0-9\-_]{20,})',  # api_key=...
        r'token["\']?\s*[:=]\s*["\']?([a-zA-Z0-9\-_]{20,})',  # token=...
    ]

    for pattern in patterns:
        error_str = re.sub(pattern, '[REDACTED_API_KEY]', error_str, flags=re.IGNORECASE)

    return error_str


def sanitize_dict(data: dict) -> dict:
    """
    Recursively sanitize dictionary to remove sensitive keys.

    Args:
        data: Dictionary that may contain sensitive information

    Returns:
        Sanitized dictionary copy
    """
    sensitive_keys = {'api_key', 'apikey', 'token', 'secret', 'password', 'auth'}

    sanitized = {}
    for key, value in data.items():
        if any(sensitive in key.lower() for sensitive in sensitive_keys):
            sanitized[key] = '[REDACTED]'
        elif isinstance(value, dict):
            sanitized[key] = sanitize_dict(value)
        elif isinstance(value, list):
            sanitized[key] = [sanitize_dict(item) if isinstance(item, dict) else item for item in value]
        else:
            sanitized[key] = value

    return sanitized
