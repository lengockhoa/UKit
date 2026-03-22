"""Project conventions - loaded from files to prevent drift."""
from pathlib import Path
from typing import Dict


class ConventionsLoader:
    """Load and manage project conventions from files."""

    def __init__(self, conventions_dir: Path):
        """Initialize with conventions directory path."""
        self.conventions_dir = conventions_dir

    def load(self, name: str) -> str:
        """
        Load conventions from file.

        Args:
            name: Convention file name (without .txt extension)

        Returns:
            Convention content as string

        Raises:
            FileNotFoundError: If convention file doesn't exist
        """
        file_path = self.conventions_dir / f"{name}.txt"

        if not file_path.exists():
            raise FileNotFoundError(f"Convention file not found: {file_path}")

        with open(file_path, 'r', encoding='utf-8') as f:
            return f.read()

    def get_all(self) -> Dict[str, str]:
        """
        Load all available conventions.

        Returns:
            Dictionary mapping convention names to their content
        """
        conventions = {}

        if not self.conventions_dir.exists():
            return conventions

        for file_path in self.conventions_dir.glob("*.txt"):
            name = file_path.stem
            with open(file_path, 'r', encoding='utf-8') as f:
                conventions[name] = f.read()

        return conventions


_conventions_cache = {}


def get_conventions_for_language(language: str, conventions_dir: Path) -> str:
    """
    Get appropriate conventions for a programming language.
    Results are cached — convention files are only read from disk once.

    Args:
        language: Language name (typescript, javascript, sql, python, etc.)
        conventions_dir: Path to conventions directory

    Returns:
        Convention text to inject into prompt (empty if no match)
    """
    # Map language to convention file
    language_map = {
        'sql': 'sql',
        'typescript': 'typescript',
        'javascript': 'typescript',  # Use TypeScript conventions for JS
        'python': 'backend',  # Python typically for backend
        'vue': 'frontend',
        'html': 'frontend',
        'css': 'frontend',
    }

    convention_name = language_map.get(language.lower())

    if not convention_name:
        return ""

    cache_key = (convention_name, str(conventions_dir))
    if cache_key in _conventions_cache:
        return _conventions_cache[cache_key]

    loader = ConventionsLoader(conventions_dir)
    try:
        content = loader.load(convention_name)
        _conventions_cache[cache_key] = content
        return content
    except FileNotFoundError:
        _conventions_cache[cache_key] = ""
        return ""
