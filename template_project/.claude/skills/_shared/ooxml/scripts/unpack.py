#!/usr/bin/env python3
"""Unpack and format XML contents of Office files (.docx, .pptx, .xlsx)"""

import random
import sys
import defusedxml.minidom
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pack import LARGE_PART, check_large_part, package_problem, serialize

# Get command line arguments
assert len(sys.argv) == 3, "Usage: python unpack.py <office_file> <output_dir>"
input_file, output_dir = sys.argv[1], sys.argv[2]

problem = package_problem(input_file)
if problem:
    sys.exit(f"Error: {problem}")

# Extract and format
output_path = Path(output_dir)
output_path.mkdir(parents=True, exist_ok=True)
zipfile.ZipFile(input_file).extractall(output_path)

# Pretty print all XML files
xml_files = list(output_path.rglob("*.xml")) + list(output_path.rglob("*.rels"))
def keep_as_is(xml_file):
    print(
        f"Not reformatted (too large): {xml_file.relative_to(output_path)} - it may be "
        "one very long line: edit it with a script, pack.py packs it as is."
    )


for xml_file in xml_files:
    if xml_file.stat().st_size > LARGE_PART:
        try:
            needs_dom = check_large_part(xml_file)
        except ValueError as e:
            sys.exit(f"Error: {e}")
        if not needs_dom:
            keep_as_is(xml_file)
            continue
    # UTF-8 first: a hand-edited part may declare something else and hold UTF-8.
    # Otherwise bytes, so the parser honours the declared encoding (UTF-16 is legal).
    data = xml_file.read_bytes()
    try:
        dom = defusedxml.minidom.parseString(data.decode("utf-8"))
    except UnicodeDecodeError:
        dom = defusedxml.minidom.parseString(data)
    pretty = serialize(dom, "ascii", indent="  ")
    # Indentation can take a part over the limit, and pack.py would then keep it
    if len(pretty) > LARGE_PART:
        keep_as_is(xml_file)
        continue
    xml_file.write_bytes(pretty)

# For .docx files, suggest an RSID for tracked changes
if input_file.endswith(".docx"):
    suggested_rsid = "".join(random.choices("0123456789ABCDEF", k=8))
    print(f"Suggested RSID for edit session: {suggested_rsid}")
