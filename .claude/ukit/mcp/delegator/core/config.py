"""Configuration loader - reads config.yaml and .env files."""
import os
import yaml
from pathlib import Path
from typing import Dict, Any


def load_config(config_path: str, env_path: str) -> Dict[str, Any]:
    """
    Load configuration from YAML and environment files.

    Args:
        config_path: Path to config.yaml
        env_path: Path to .env file

    Returns:
        Parsed configuration dictionary

    Raises:
        FileNotFoundError: If required files are missing
        ValueError: If required environment variables are not set
    """
    # Load .env file
    if not Path(env_path).exists():
        raise FileNotFoundError(f".env file not found at {env_path}")

    env_vars = {}
    with open(env_path, 'r') as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                key, value = line.split('=', 1)
                value = value.strip()
                # Strip surrounding quotes (single or double)
                if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
                    value = value[1:-1]
                env_vars[key.strip()] = value

    # Load config.yaml
    if not Path(config_path).exists():
        raise FileNotFoundError(f"config.yaml not found at {config_path}")

    with open(config_path, 'r') as f:
        config = yaml.safe_load(f)

    # Replace ${VAR} placeholders with environment variables
    config = _replace_env_vars(config, env_vars)

    # Validate required keys
    _validate_config(config)

    return config


def _replace_env_vars(obj: Any, env_vars: Dict[str, str]) -> Any:
    """Recursively replace ${VAR} placeholders in config."""
    if isinstance(obj, dict):
        return {k: _replace_env_vars(v, env_vars) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [_replace_env_vars(item, env_vars) for item in obj]
    elif isinstance(obj, str) and obj.startswith('${') and obj.endswith('}'):
        var_name = obj[2:-1]
        if var_name not in env_vars:
            raise ValueError(f"Environment variable {var_name} not found in .env")
        return env_vars[var_name]
    return obj


def _validate_config(config: Dict[str, Any]):
    """Validate required configuration keys."""
    required_sections = ['server', 'models', 'routing', 'safety']

    for section in required_sections:
        if section not in config:
            raise ValueError(f"Missing required config section: {section}")

    # Validate model configs
    for model_name, model_config in config['models'].items():
        required_keys = ['provider', 'base_url', 'api_key', 'model']
        for key in required_keys:
            if key not in model_config:
                raise ValueError(f"Missing {key} in model config: {model_name}")
