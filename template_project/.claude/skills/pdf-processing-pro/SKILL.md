---
name: pdf-processing-pro
description: Production-ready PDF processing - forms, tables, OCR, validation, batch, plus basic merge/split/rotate. Use when extracting text/tables from a PDF, filling PDF forms, OCR-ing scans, creating/modifying PDFs, or running large-volume or robust PDF workflows.
---

# PDF Processing Pro

PDF recipes for forms, tables, OCR and batch work, with one included script (`scripts/analyze_form.py`). Everything else is library code you run yourself.

## Quick start

### Extract text from PDF

```python
import pdfplumber

with pdfplumber.open("document.pdf") as pdf:
    text = pdf.pages[0].extract_text()
    print(text)
```

### Analyze PDF form (using included script)

```bash
python scripts/analyze_form.py input.pdf --output fields.json
# Returns: JSON with all form fields, types, and positions
```

### Fill a PDF form

The `pdf` skill ships the filling scripts. From the project root:

```bash
python .claude/skills/pdf/scripts/extract_form_field_info.py input.pdf field_info.json
# write field_values.json: [{"field_id": "...", "page": 1, "value": "..."}]
python .claude/skills/pdf/scripts/fill_fillable_fields.py input.pdf field_values.json output.pdf
# Checks field ids, pages and values before writing
```

### Extract tables from PDF

```python
import csv
import pdfplumber

with pdfplumber.open("report.pdf") as pdf, open("tables.csv", "w", newline="", encoding="utf-8") as f:
    out = csv.writer(f)
    for page in pdf.pages:
        for table in page.extract_tables():
            out.writerows(table)
```

### Basic manipulation (pypdf)

```python
from pypdf import PdfReader, PdfWriter

writer = PdfWriter()
for path in ["a.pdf", "b.pdf"]:
    for page in PdfReader(path).pages:
        writer.add_page(page)
with open("merged.pdf", "wb") as f:
    writer.write(f)
```

Tool choice: `pypdf`/`qpdf` manipulation, `pdfplumber` text/tables, `pytesseract` + `pdf2image` OCR, `reportlab` generation.

## Advanced topics

### PDF Form Processing

For complete form workflows including:
- Field analysis and detection
- Dynamic form filling
- Validation rules
- Multi-page forms
- Checkbox and radio button handling

See [FORMS.md](FORMS.md)

### Table Extraction

For complex table extraction:
- Multi-page tables
- Merged cells
- Nested tables
- Custom table detection
- Export to CSV/Excel

See [TABLES.md](TABLES.md)

### OCR Processing

For scanned PDFs and image-based documents:
- Tesseract integration
- Language support
- Image preprocessing
- Confidence scoring
- Batch OCR

See [OCR.md](OCR.md)

## Included script

**analyze_form.py** - Extract form field information
```bash
python scripts/analyze_form.py input.pdf [--output fields.json] [--summary] [--verbose]
```

Exit codes: 0 success, 1 file not found, 2 invalid input, 3 processing error.

## Common workflows

Three worked workflows (form submissions, report data extraction, batch processing): [`workflows-and-troubleshooting.md`](workflows-and-troubleshooting.md#common-workflows).

## Dependencies

The script and recipes use:

```bash
pip install pdfplumber pypdf pillow pytesseract pandas
```

Optional for OCR:
```bash
# Install tesseract-ocr system package
# macOS: brew install tesseract
# Ubuntu: apt-get install tesseract-ocr
# Windows: Download from GitHub releases
```

## Performance tips

- **Process page by page** and write results as you go
- **Cache extracted data** to avoid re-processing
- **Validate inputs early** to fail fast

## Best practices

1. **Always validate inputs** before processing
2. **Use try-except** in custom scripts
3. **Log all operations** for debugging
4. **Test with sample PDFs** before production
5. **Set timeouts** for long-running operations
6. **Check exit codes** in automation
7. **Backup originals** before modification

## Troubleshooting

Common issues (missing modules, tesseract not found, memory errors on large PDFs, permission errors) and fixes: [`workflows-and-troubleshooting.md`](workflows-and-troubleshooting.md#troubleshooting).

## Getting help

```bash
python scripts/analyze_form.py --help
```

For detailed documentation on specific topics, see:
- [FORMS.md](FORMS.md) - Complete form processing guide
- [TABLES.md](TABLES.md) - Advanced table extraction
- [OCR.md](OCR.md) - Scanned PDF processing
