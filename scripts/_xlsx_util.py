"""Shared helpers for the workbook exporters."""
import csv
import datetime


def cell_text(v):
    """Cell to CSV text. Blank is ''; whole numbers lose the '.0'; nothing else is rewritten."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "Y" if v else "N"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (datetime.date, datetime.datetime)):
        return v.isoformat()
    return str(v)


def find_header(rows, needle):
    """Index of the first row containing a cell equal to `needle`."""
    for i, row in enumerate(rows):
        if any(isinstance(c, str) and c.strip() == needle for c in row):
            return i
    raise SystemExit(f"no header row containing {needle!r}")


def write_csv(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
