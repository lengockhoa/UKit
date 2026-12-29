# PDF Processing Pro — Common Workflows and Troubleshooting

## Common workflows

### Workflow 1: Process form submissions

1. Analyze the form: `python scripts/analyze_form.py template.pdf --output schema.json`
2. Check the submission against the schema ([FORMS.md](FORMS.md#schema-based-validation))
3. Fill the form ([FORMS.md](FORMS.md#programmatic-filling))
4. Open the result and read the values back:

```python
from pypdf import PdfReader

for name, field in PdfReader("completed.pdf").get_fields().items():
    print(name, field.get("/V"))
```

### Workflow 2: Extract data from reports

```python
import csv
import pdfplumber

with pdfplumber.open("monthly_report.pdf") as pdf:
    with open("data.csv", "w", newline="", encoding="utf-8") as f:
        out = csv.writer(f)
        for page in pdf.pages:
            for table in page.extract_tables():
                out.writerows(table)
    with open("report.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(page.extract_text() for page in pdf.pages))
```

### Workflow 3: Batch processing

```python
from pathlib import Path
import pdfplumber

Path("processed").mkdir(exist_ok=True)
for pdf_file in Path("invoices").glob("*.pdf"):
    try:
        with pdfplumber.open(pdf_file) as pdf:
            text = "\n".join(page.extract_text() for page in pdf.pages)
    except Exception as e:
        print(f"Failed: {pdf_file} - {e}")
        continue
    (Path("processed") / f"{pdf_file.stem}.txt").write_text(text, encoding="utf-8")
```

## Troubleshooting

### Common issues

**"Module not found" errors**:
```bash
pip install pdfplumber pypdf pillow pytesseract pandas
```

**Tesseract not found**:
```bash
# Install tesseract system package (see Dependencies)
```

**Memory errors with large PDFs**:
```python
# Process page by page instead of loading entire PDF
with pdfplumber.open("large.pdf") as pdf:
    for page in pdf.pages:
        text = page.extract_text()
        # Process page immediately
```
