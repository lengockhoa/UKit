---
name: pdf-processing
description: Production-ready PDF processing toolkit with forms, tables, OCR, validation, and batch operations. Use when extracting text/tables from a PDF, filling or reading PDF forms, OCR-ing scans, or creating/modifying PDFs.
enabledByDefault: false
---

# PDF Processing

Comprehensive PDF toolkit combining basic manipulation (merge/split/rotate) with advanced processing (forms, OCR, tables).

## Quick Start

### Basic Operations (pypdf)

```python
from pypdf import PdfReader, PdfWriter

# Read & Extract Text
reader = PdfReader("doc.pdf")
text = reader.pages[0].extract_text()

# Merge PDFs
writer = PdfWriter()
for path in ["a.pdf", "b.pdf"]:
    reader = PdfReader(path)
    for page in reader.pages:
        writer.add_page(page)
with open("merged.pdf", "wb") as f:
    writer.write(f)
```

### Advanced Processing (Included Scripts)

This skill includes production-ready scripts in `scripts/`:

```bash
# Analyze PDF form fields
python scripts/analyze_form.py input.pdf --output fields.json

# Fill PDF form with validation
python scripts/fill_form.py input.pdf data.json output.pdf

# Extract tables to CSV
python scripts/extract_tables.py report.pdf --output tables.csv
```

## Features

- **Forms:** Complete form processing (analyze, fill, validate)
- **Tables:** Advanced extraction (multi-page, merged cells)
- **OCR:** Process scanned documents (via Tesseract)
- **Manipulation:** Merge, split, rotate, watermark, encrypt
- **Validation:** Pre/post-processing checks

## Tools & Libraries

| Task | Recommended Tool |
|------|------------------|
| **Basic manipulation** | `pypdf` (Python) or `qpdf` (CLI) |
| **Text/Table extraction** | `pdfplumber` |
| **Form filling** | `pypdf` or included `fill_form.py` |
| **OCR** | `pytesseract` + `pdf2image` |
| **Generation** | `reportlab` |

## Common Workflows

### 1. Process Form Submissions
```bash
# 1. Analyze structure
python scripts/analyze_form.py template.pdf --output schema.json

# 2. Fill with data
python scripts/fill_form.py template.pdf submission.json completed.pdf
```

### 2. Extract Data from Reports
```bash
# Extract tables to CSV
python scripts/extract_tables.py monthly_report.pdf --output data.csv
```

### 3. OCR Scanned Documents
```python
import pytesseract
from pdf2image import convert_from_path

images = convert_from_path('scanned.pdf')
text = pytesseract.image_to_string(images[0])
```

## Included Scripts

- `analyze_form.py`: Extract form field info
- `fill_form.py`: Fill forms with validation
- `extract_tables.py`: Export tables to CSV/Excel
- `extract_text.py`: Extract text preserving layout
- `merge_pdfs.py`: Merge multiple files
- `split_pdf.py`: Split into pages
- `validate_pdf.py`: Check file integrity

## Dependencies

```bash
pip install pdfplumber pypdf pillow pytesseract pandas reportlab
```

For OCR, install system tesseract (e.g., `brew install tesseract` or `apt-get install tesseract-ocr`).
