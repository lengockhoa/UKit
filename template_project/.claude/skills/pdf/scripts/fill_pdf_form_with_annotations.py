import json
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.annotations import FreeText


# Fills a PDF by adding text annotations defined in `fields.json`. See forms.md.


def transform_coordinates(bbox, image_width, image_height, pdf_width, pdf_height):
    """Transform bounding box from image coordinates to PDF coordinates"""
    # Image coordinates: origin at top-left, y increases downward
    # PDF coordinates: origin at bottom-left, y increases upward
    x_scale = pdf_width / image_width
    y_scale = pdf_height / image_height
    
    left = bbox[0] * x_scale
    right = bbox[2] * x_scale
    
    # Flip Y coordinates for PDF
    top = pdf_height - (bbox[1] * y_scale)
    bottom = pdf_height - (bbox[3] * y_scale)
    
    return left, bottom, right, top


def apply_page_rotation(page):
    """Turn a /Rotate page into an upright one that looks the same.

    The page image that the boxes are measured on already has the rotation
    applied, and text added to a rotated page would be drawn sideways.
    """
    rotation = page.rotation % 360
    if not rotation:
        return
    from pypdf.generic import NameObject, RectangleObject

    box = page.mediabox
    left, bottom = float(box.left), float(box.bottom)
    width, height = float(box.width), float(box.height)

    def moved(x, y):
        x, y = float(x) - left, float(y) - bottom
        return {90: (y, width - x), 180: (width - x, height - y), 270: (height - y, x)}[rotation]

    # pypdf moves the content and the page boxes, not the existing annotations
    for reference in page.get("/Annots", []):
        annotation = reference.get_object()
        if "/Rect" not in annotation:
            continue
        x0, y0, x1, y1 = annotation["/Rect"]
        (ax, ay), (bx, by) = moved(x0, y0), moved(x1, y1)
        annotation[NameObject("/Rect")] = RectangleObject(
            (min(ax, bx), min(ay, by), max(ax, bx), max(ay, by))
        )
    page.transfer_rotation_to_content()


def fill_pdf_form(input_pdf_path, fields_json_path, output_pdf_path):
    """Fill the PDF form with data from fields.json"""
    
    # `fields.json` format described in forms.md.
    with open(fields_json_path, "r", encoding="utf-8-sig") as f:
        fields_data = json.load(f)
    
    # Open the PDF
    reader = PdfReader(input_pdf_path)
    writer = PdfWriter()
    
    # Copy all pages to writer
    writer.append(reader)
    
    upright = {}
    for page_num in {
        field["page_number"]
        for field in fields_data["form_fields"]
        if field.get("entry_text", {}).get("text")
    }:
        if getattr(reader.pages[page_num - 1], "rotation", 0) % 360:
            upright[page_num] = writer.pages[page_num - 1]
            apply_page_rotation(upright[page_num])
    
    # Get PDF dimensions for each page
    pdf_dimensions = {}
    pdf_origins = {}
    for i, page in enumerate(reader.pages):
        mediabox = upright.get(i + 1, page).mediabox
        pdf_dimensions[i + 1] = [mediabox.width, mediabox.height]
        # A page's mediabox need not start at (0, 0)
        pdf_origins[i + 1] = [mediabox.left, mediabox.bottom]
    
    # Process each form field
    annotations = []
    for field in fields_data["form_fields"]:
        page_num = field["page_number"]
        
        # Get page dimensions and transform coordinates.
        page_info = next(p for p in fields_data["pages"] if p["page_number"] == page_num)
        image_width = page_info["image_width"]
        image_height = page_info["image_height"]
        pdf_width, pdf_height = pdf_dimensions[page_num]
        
        transformed_entry_box = transform_coordinates(
            field["entry_bounding_box"],
            image_width, image_height,
            pdf_width, pdf_height
        )
        
        origin_x, origin_y = pdf_origins[page_num]
        left, bottom, right, top = transformed_entry_box
        transformed_entry_box = (
            left + origin_x, bottom + origin_y, right + origin_x, top + origin_y
        )
        
        # Skip empty fields
        if "entry_text" not in field or "text" not in field["entry_text"]:
            continue
        entry_text = field["entry_text"]
        text = entry_text["text"]
        if not text:
            continue
        
        font_name = entry_text.get("font", "Arial")
        font_size = str(entry_text.get("font_size", 14)) + "pt"
        font_color = entry_text.get("font_color", "000000")

        # Font size/color seems to not work reliably across viewers:
        # https://github.com/py-pdf/pypdf/issues/2084
        annotation = FreeText(
            text=text,
            rect=transformed_entry_box,
            font=font_name,
            font_size=font_size,
            font_color=font_color,
            border_color=None,
            background_color=None,
        )
        annotations.append(annotation)
        # page_number is 0-based for pypdf
        writer.add_annotation(page_number=page_num - 1, annotation=annotation)
        
    # Save the filled PDF
    with open(output_pdf_path, "wb") as output:
        writer.write(output)
    
    print(f"Successfully filled PDF form and saved to {output_pdf_path}")
    print(f"Added {len(annotations)} text annotations")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print("Usage: fill_pdf_form_with_annotations.py [input pdf] [fields.json] [output pdf]")
        sys.exit(1)
    input_pdf = sys.argv[1]
    fields_json = sys.argv[2]
    output_pdf = sys.argv[3]
    
    fill_pdf_form(input_pdf, fields_json, output_pdf)