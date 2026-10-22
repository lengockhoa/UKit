from fixtures.a.slug import slugify


def test_basic():
    assert slugify("Hello World") == "hello-world"


def test_collapses_and_strips():
    assert slugify("  a -- b  ") == "a-b"


def test_ascii_fold():
    assert slugify("Café Déjà") == "cafe-deja"


def test_empty():
    assert slugify("") == ""


def test_symbols_only():
    assert slugify("!!!") == ""
