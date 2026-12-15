"""Export the local business list to businesses.csv (name,address,phone,website).
Usage: python -I scripts/export-businesses.py <businesses.xlsx> <outDir>
The first sheet is used. Columns are positional: name, address, phone, website. Rows with no name are skipped.
"""
import os
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _xlsx_util import cell_text, write_csv  # noqa: E402


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src, out = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    ws = openpyxl.load_workbook(src, read_only=True, data_only=True).worksheets[0]
    body, skipped = [], 0
    for r in ws.iter_rows(values_only=True):
        r = list(r) + [None] * (4 - len(r))
        name = cell_text(r[0]).strip()
        if not name:
            skipped += 1
            continue
        body.append([name, cell_text(r[1]).strip(), cell_text(r[2]).strip(), cell_text(r[3]).strip()])
    write_csv(os.path.join(out, "businesses.csv"), ["name", "address", "phone", "website"], body)
    print(f"businesses: {len(body)} rows (skipped {skipped} with no name) -> {out}/businesses.csv")


if __name__ == "__main__":
    main()
