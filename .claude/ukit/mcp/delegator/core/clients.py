"""AI client factory - creates OpenAI-compatible clients for different models."""
from openai import OpenAI
from typing import Dict, Any


class AIClientFactory:
    """Factory for creating AI model clients."""

    def __init__(self, config: Dict[str, Any]):
        """
        Initialize factory with configuration.

        Args:
            config: Configuration dictionary from config.yaml
        """
        self.config = config
        self._clients = {}

    def get_client(self, model_key: str) -> OpenAI:
        """
        Get or create OpenAI client for specified model.

        Args:
            model_key: Model key from config (e.g., 'gpt52', 'codex', 'glm')

        Returns:
            OpenAI client instance

        Raises:
            ValueError: If model_key not found in config
        """
        if model_key not in self.config['models']:
            raise ValueError(f"Model {model_key} not found in config")

        # Return cached client if exists
        if model_key in self._clients:
            return self._clients[model_key]

        model_config = self.config['models'][model_key]

        # Create OpenAI client (works for OpenAI-compatible endpoints)
        client = OpenAI(
            api_key=model_config['api_key'],
            base_url=model_config['base_url'],
        )

        self._clients[model_key] = client
        return client

    def get_model_name(self, model_key: str) -> str:
        """
        Get actual model name for API calls.

        Args:
            model_key: Model key from config

        Returns:
            Model name string (e.g., "gpt-5.2")
        """
        if model_key not in self.config['models']:
            raise ValueError(f"Model {model_key} not found in config")

        return self.config['models'][model_key]['model']

    def get_timeout(self, model_key: str) -> int:
        """
        Get timeout for model.

        Args:
            model_key: Model key from config

        Returns:
            Timeout in seconds
        """
        if model_key not in self.config['models']:
            raise ValueError(f"Model {model_key} not found in config")

        return self.config['models'][model_key].get('timeout', 60)

    def get_max_tokens(self, model_key: str) -> int:
        """
        Get max output tokens for model.

        Args:
            model_key: Model key from config

        Returns:
            Max tokens
        """
        if model_key not in self.config['models']:
            raise ValueError(f"Model {model_key} not found in config")

        return self.config['models'][model_key].get('max_tokens', 4000)

    def supports_image(self, model_key: str) -> bool:
        """
        Check if model supports image input.

        Args:
            model_key: Model key from config

        Returns:
            True if model supports images
        """
        if model_key not in self.config['models']:
            return False

        return self.config['models'][model_key].get('supports_image', False)
