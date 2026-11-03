from __future__ import annotations

import csv
import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Optional

import pdfplumber
from openpyxl import load_workbook


MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_XLSX_EXPANDED_BYTES = 50 * 1024 * 1024
MAX_PDF_PAGES = 300
MAX_WORKSHEET_CELLS = 1_000_000
MAX_SOURCE_ROWS = 20_000
MAX_SOURCE_COLUMNS = 250
SUPPORTED_EXTENSIONS = {".pdf", ".xlsx", ".csv"}


class DocumentError(ValueError):
    """A document cannot be safely or usefully parsed."""


@dataclass(frozen=True)
class SourceRow:
    cells: list[str]
    page: Optional[int] = None
    sheet: Optional[str] = None
    row: Optional[int] = None


@dataclass(frozen=True)
class ParsedDocument:
    rows: list[SourceRow]
    warnings: list[str]


def parse_document(file_name: str, content: bytes) -> ParsedDocument:
    extension = PurePosixPath(file_name).suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise DocumentError("Unsupported file type. Upload a PDF, XLSX, or CSV document.")
    if not content:
        raise DocumentError("The uploaded document is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise DocumentError("The uploaded document exceeds the 10 MB limit.")

    if extension == ".pdf":
        if not content.lstrip().startswith(b"%PDF"):
            raise DocumentError("The file extension says PDF, but the file is not a valid PDF.")
        return _parse_pdf(content)
    if extension == ".xlsx":
        if not content.startswith(b"PK"):
            raise DocumentError("The file extension says XLSX, but the file is not a valid Excel workbook.")
        return _parse_xlsx(content)
    try:
        if content.startswith(b"%PDF") or content.startswith(b"PK\x03\x04") or b"\x00" in content:
            raise DocumentError("The file does not appear to be a UTF-8 CSV document.")
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise DocumentError("CSV files must use UTF-8 text encoding.") from exc
    if not text.strip():
        raise DocumentError("The uploaded CSV contains no rows.")
    try:
        dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows: list[SourceRow] = []
    try:
        for index, row in enumerate(csv.reader(io.StringIO(text), dialect), start=1):
            if index > MAX_SOURCE_ROWS:
                raise DocumentError(f"Documents are limited to {MAX_SOURCE_ROWS} rows.")
            if len(row) > MAX_SOURCE_COLUMNS:
                raise DocumentError(f"Documents are limited to {MAX_SOURCE_COLUMNS} columns per row.")
            rows.append(SourceRow([_clean(cell) for cell in row], row=index))
    except csv.Error as exc:
        raise DocumentError("The CSV has malformed quoting or delimiters. Please correct the file and try again.") from exc
    rows = [row for row in rows if any(row.cells)]
    if not rows:
        raise DocumentError("The uploaded CSV contains no usable rows.")
    return ParsedDocument(rows=rows, warnings=[])


def _parse_pdf(content: bytes) -> ParsedDocument:
    rows: list[SourceRow] = []
    warnings: list[str] = []
    try:
        with pdfplumber.open(io.BytesIO(content)) as pdf:
            if not pdf.pages:
                raise DocumentError("The PDF contains no pages.")
            if len(pdf.pages) > MAX_PDF_PAGES:
                raise DocumentError(f"PDFs are limited to {MAX_PDF_PAGES} pages.")
            for page_number, page in enumerate(pdf.pages, start=1):
                tables = page.extract_tables() or []
                if tables:
                    for table in tables:
                        for row_number, cells in enumerate(table, start=1):
                            cleaned = [_clean(cell or "") for cell in cells]
                            if any(cleaned):
                                rows.append(SourceRow(cleaned, page=page_number, row=row_number))
                                _check_row_limits(rows[-1], len(rows))
                else:
                    page_text = page.extract_text(layout=True) or page.extract_text() or ""
                    lines = [line.strip() for line in page_text.splitlines() if line.strip()]
                    if not lines:
                        warnings.append(f"Page {page_number} contains no extractable text or table.")
                    for row_number, line in enumerate(lines, start=1):
                        cells = _split_pdf_line(line)
                        rows.append(SourceRow(cells, page=page_number, row=row_number))
                        _check_row_limits(rows[-1], len(rows))
    except DocumentError:
        raise
    except Exception as exc:
        raise DocumentError("Could not read this PDF. It may be encrypted or damaged.") from exc
    if not rows and not warnings:
        raise DocumentError("No text or tables could be extracted from this PDF. Scanned image PDFs are not supported yet.")
    if not rows:
        warnings.append("This appears to be a scanned or image-only PDF; OCR is not supported.")
    return ParsedDocument(rows=rows, warnings=warnings)


def _parse_xlsx(content: bytes) -> ParsedDocument:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            if len(archive.infolist()) > 5000:
                raise DocumentError("The Excel workbook contains too many internal files.")
            expanded_size = sum(item.file_size for item in archive.infolist())
            if expanded_size > MAX_XLSX_EXPANDED_BYTES:
                raise DocumentError("The Excel workbook expands beyond the 50 MB processing limit.")
            if "[Content_Types].xml" not in archive.namelist():
                raise DocumentError("The file extension says XLSX, but the file is not an Excel workbook.")
        workbook = load_workbook(io.BytesIO(content), read_only=False, data_only=True)
        if len(workbook.worksheets) > 50:
            raise DocumentError("Workbooks are limited to 50 worksheets.")
        rows: list[SourceRow] = []
        total_cells = 0
        for worksheet in workbook.worksheets:
            total_cells += worksheet.max_row * worksheet.max_column
            if total_cells > MAX_WORKSHEET_CELLS:
                raise DocumentError("The workbook exceeds the 1,000,000-cell processing limit.")
            merged_values: dict[tuple[int, int], object] = {}
            for merged in worksheet.merged_cells.ranges:
                value = worksheet.cell(merged.min_row, merged.min_col).value
                for row_index in range(merged.min_row, merged.max_row + 1):
                    for col_index in range(merged.min_col, merged.max_col + 1):
                        merged_values[(row_index, col_index)] = value
            for row_index in range(1, worksheet.max_row + 1):
                cells = []
                for col_index in range(1, worksheet.max_column + 1):
                    value = worksheet.cell(row_index, col_index).value
                    if value is None:
                        value = merged_values.get((row_index, col_index))
                    cells.append(_clean(str(value) if value is not None else ""))
                if any(cells):
                    rows.append(SourceRow(cells, sheet=worksheet.title, row=row_index))
                    _check_row_limits(rows[-1], len(rows))
        workbook.close()
    except DocumentError:
        raise
    except Exception as exc:
        raise DocumentError("Could not read this Excel workbook. It may be damaged or password protected.") from exc
    if not rows:
        raise DocumentError("The Excel workbook contains no non-empty cells.")
    return ParsedDocument(rows=rows, warnings=[])


def _split_pdf_line(line: str) -> list[str]:
    if "|" in line:
        return [_clean(cell) for cell in line.split("|")]
    cells = re.split(r"\s{2,}", line.strip())
    return [_clean(cell) for cell in cells]


def _clean(value: str) -> str:
    return "\n".join(re.sub(r"[ \t]+", " ", line).strip() for line in value.splitlines()).strip()


def _check_row_limits(row: SourceRow, count: int) -> None:
    if count > MAX_SOURCE_ROWS:
        raise DocumentError(f"Documents are limited to {MAX_SOURCE_ROWS} rows.")
    if len(row.cells) > MAX_SOURCE_COLUMNS:
        raise DocumentError(f"Documents are limited to {MAX_SOURCE_COLUMNS} columns per row.")
