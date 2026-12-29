#!/usr/bin/env python3
"""
Tool to pack a directory into a .docx, .pptx, or .xlsx file with XML formatting undone.

Example usage:
    python pack.py <input_directory> <office_file> [--force]
"""

import argparse
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.parsers import expat


TEXT_ELEMENTS = {"t", "delText", "instrText", "delInstrText"}

# A DOM takes about 30 times the size of the part. Above this a part is kept
# byte for byte, so a 50 MB sheet does not take gigabytes and many minutes.
LARGE_PART = 10 * 1024 * 1024


def main():
    parser = argparse.ArgumentParser(description="Pack a directory into an Office file")
    parser.add_argument("input_directory", help="Unpacked Office document directory")
    parser.add_argument("output_file", help="Output Office file (.docx/.pptx/.xlsx)")
    parser.add_argument("--force", action="store_true", help="Skip validation")
    args = parser.parse_args()

    try:
        success = pack_document(
            args.input_directory, args.output_file, validate=not args.force
        )

        # Show warning if validation was skipped
        if args.force:
            print("Warning: Skipped validation, file may be corrupt", file=sys.stderr)
        # Exit with error if validation failed
        elif not success:
            print("Contents would produce a corrupt file.", file=sys.stderr)
            print("Please validate XML before repacking.", file=sys.stderr)
            print("Use --force to skip validation and pack anyway.", file=sys.stderr)
            sys.exit(1)

    except ValueError as e:
        sys.exit(f"Error: {e}")


def pack_document(input_dir, output_file, validate=False):
    """Pack a directory into an Office file (.docx/.pptx/.xlsx).

    Args:
        input_dir: Path to unpacked Office document directory
        output_file: Path to output Office file
        validate: If True, validates with soffice (default: False)

    Returns:
        bool: True if successful, False if validation failed
    """
    input_dir = Path(input_dir)
    output_file = Path(output_file)

    if not input_dir.is_dir():
        raise ValueError(f"{input_dir} is not a directory")
    if output_file.suffix.lower() not in {".docx", ".pptx", ".xlsx"}:
        raise ValueError(f"{output_file} must be a .docx, .pptx, or .xlsx file")

    # Work in temporary directory to avoid modifying original
    with tempfile.TemporaryDirectory() as temp_dir:
        temp_content_dir = Path(temp_dir) / "content"
        shutil.copytree(input_dir, temp_content_dir)

        # Process XML files to remove pretty-printing whitespace
        for pattern in ["*.xml", "*.rels"]:
            for xml_file in temp_content_dir.rglob(pattern):
                condense_xml(xml_file)

        # Create final Office file as zip archive. Build and validate it in the
        # temporary directory so a failed run leaves an existing file untouched.
        packed_file = Path(temp_dir) / output_file.name
        with zipfile.ZipFile(packed_file, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in temp_content_dir.rglob("*"):
                if f.is_file():
                    zf.write(f, f.relative_to(temp_content_dir))

        # Validate if requested
        if validate and not validate_document(packed_file):
            return False

        output_file.parent.mkdir(parents=True, exist_ok=True)
        # Copy the bytes in, so an existing file keeps its permissions and a
        # link still points at its target.
        shutil.copyfile(packed_file, output_file)

    return True


def validate_document(doc_path):
    """Validate document by converting to HTML with soffice."""
    # Determine the correct filter based on file extension
    filter_name = {
        ".docx": "html:HTML",
        ".pptx": "html:impress_html_Export",
        ".xlsx": "html:HTML (StarCalc)",
    }[doc_path.suffix.lower()]

    with tempfile.TemporaryDirectory() as temp_dir:
        try:
            result = subprocess.run(
                [
                    "soffice",
                    "--headless",
                    "--convert-to",
                    filter_name,
                    "--outdir",
                    temp_dir,
                    str(doc_path),
                ],
                capture_output=True,
                timeout=10,
                text=True,
            )
            if not (Path(temp_dir) / f"{doc_path.stem}.html").exists():
                error_msg = result.stderr.strip() or "Document validation failed"
                print(f"Validation error: {error_msg}", file=sys.stderr)
                return False
            return True
        except FileNotFoundError:
            print("Warning: soffice not found. Skipping validation.", file=sys.stderr)
            return True
        except subprocess.TimeoutExpired:
            print("Validation error: Timeout during conversion", file=sys.stderr)
            return False
        except Exception as e:
            print(f"Validation error: {e}", file=sys.stderr)
            return False


# Stand-ins (Unicode noncharacters) for the control characters minidom writes raw.
_MARKS = {"\r": "\ufdd0", "\n": "\ufdd1", "\t": "\ufdd2"}


def package_problem(path):
    """Why a file cannot be opened as an Office package, or None when it can."""
    path = Path(path)
    if not path.is_file():
        return f"{path} not found"
    with path.open("rb") as handle:
        head = handle.read(8)
    # Office stores an encrypted .docx/.pptx/.xlsx in the old binary container
    if head == bytes.fromhex("D0CF11E0A1B11AE1"):
        return (
            f"{path} is password protected or in the old binary format. Open it "
            "in Office, remove the password and save it as .docx, .pptx or .xlsx."
        )
    if not zipfile.is_zipfile(path):
        return f"{path} is not an Office package: it is damaged or incomplete."
    return None


def serialize(dom, encoding, indent=""):
    """dom.toxml/toprettyxml that keeps &#13; &#10; &#9; as references.

    Written raw, a reader turns them into spaces in attributes (alt text,
    validation messages) and a carriage return in text into a newline.
    """
    changed = []
    for element in dom.getElementsByTagName("*"):
        nodes = [(attr, "value", "\r\n\t") for attr in element.attributes.values()]
        nodes += [
            (child, "data", "\r")
            for child in element.childNodes
            if child.nodeType == child.TEXT_NODE
        ]
        for node, name, chars in nodes:
            old = new = getattr(node, name)
            for char in chars:
                new = new.replace(char, _MARKS[char])
            if new != old:
                changed.append((node, name, old))
                setattr(node, name, new)
    try:
        if indent:
            data = dom.toprettyxml(indent=indent, encoding=encoding)
        else:
            data = dom.toxml(encoding=encoding)
    finally:
        for node, name, old in changed:
            setattr(node, name, old)
    if not changed:
        return data
    text = data.decode(encoding)
    for char, mark in _MARKS.items():
        reference = f"&#{ord(char)};"
        text = text.replace(mark, reference).replace(f"&#{ord(mark)};", reference)
    return text.encode(encoding, "xmlcharrefreplace")


def check_large_part(xml_file):
    """Stream a part too large for a DOM, refusing entity declarations and bad XML.

    Returns True when it only reads as UTF-8 against its declaration (hand-edited),
    so it still has to go through the DOM to be rewritten.
    """
    name = Path(xml_file).name

    def refuse(entity, *_):
        raise ValueError(f"{name} declares the XML entity {entity!r}: not accepted")

    error = None
    for encoding in (None, "utf-8"):
        parser = expat.ParserCreate(encoding)
        parser.EntityDeclHandler = parser.UnparsedEntityDeclHandler = refuse
        try:
            with open(xml_file, "rb") as f:
                parser.ParseFile(f)
            return encoding is not None
        except expat.ExpatError as e:
            error = error or e
    raise ValueError(f"{name} is not well-formed XML: {error}")


def condense_xml(xml_file):
    """Strip unnecessary whitespace and remove comments."""
    if Path(xml_file).stat().st_size > LARGE_PART and not check_large_part(xml_file):
        return
    # Imported here so that validate.py, which imports this module, can do without it
    import defusedxml.minidom

    # UTF-8 first: a hand-edited part may declare something else and hold UTF-8.
    # Otherwise bytes, so the parser honours the declared encoding (UTF-16 is legal).
    with open(xml_file, "rb") as f:
        data = f.read()
    try:
        dom = defusedxml.minidom.parseString(data.decode("utf-8"))
    except UnicodeDecodeError:
        dom = defusedxml.minidom.parseString(data)

    # Process each element to remove whitespace and comments
    for element in dom.getElementsByTagName("*"):
        # Keep the content of text elements as is: whitespace there is data
        # (w:t, w:delText, w:instrText, and the unprefixed <t> of xlsx)
        if element.tagName.split(":")[-1] in TEXT_ELEMENTS or (
            element.getAttribute("xml:space") == "preserve"
        ):
            continue

        # Remove whitespace-only text nodes and comment nodes
        for child in list(element.childNodes):
            if (
                child.nodeType == child.TEXT_NODE
                and child.nodeValue
                and child.nodeValue.strip() == ""
            ) or child.nodeType == child.COMMENT_NODE:
                element.removeChild(child)

    # Write back the condensed XML
    with open(xml_file, "wb") as f:
        f.write(serialize(dom, "UTF-8"))


if __name__ == "__main__":
    main()
