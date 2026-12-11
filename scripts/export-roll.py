"""Export the Houses and People sheets of the roll workbook to houses.csv and people.csv.
Usage: python scripts/export-roll.py <Residents_by_House_clean.xlsx> <outDir>
Columns are exactly the workbook headers. The outputs contain resident data: keep them in seed-data/.
"""
import os
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _xlsx_util import cell_text, find_header, write_csv  # noqa: E402


def export(wb, sheet, out_path):
    rows = list(wb[sheet].iter_rows(values_only=True))
    h = find_header(rows, "House No")
    header = [cell_text(c) for c in rows[h]]
    while header and header[-1] == "":
        header.pop()
    body = [[cell_text(c) for c in r[: len(header)]] for r in rows[h + 1:]]
    body = [r for r in body if any(r)]
    write_csv(out_path, header, body)
    print(f"{sheet}: {len(body)} rows -> {out_path}")


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src, out = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    export(wb, "Houses", os.path.join(out, "houses.csv"))
    export(wb, "People", os.path.join(out, "people.csv"))


if __name__ == "__main__":
    main()
