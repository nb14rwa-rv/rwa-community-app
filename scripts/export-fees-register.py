"""Export the site-wise register to fees-register.csv (house_no,name,m_type,status,y2017..y2026).
Usage: python scripts/export-fees-register.py <register.xlsx> <outDir>
Sheet1 is used; the header row is the one containing 'House No'. Cell text is kept raw (trimmed);
rows without a house number are dropped.
"""
import os
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _xlsx_util import cell_text, find_header, write_csv  # noqa: E402

YEARS = list(range(2017, 2027))


def year_col(hdr, y):
    label = f"{y}-{str(y + 1)[2:]}"  # e.g. 2017-18
    return hdr.index(label)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src, out = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    rows = list(wb["Sheet1"].iter_rows(values_only=True))
    h = find_header(rows, "House No")
    hdr = [c.strip() if isinstance(c, str) else c for c in rows[h]]
    idx = [hdr.index(n) for n in ("House No", "Name(Sri/Smt)", "M Type", "Status")] + [year_col(hdr, y) for y in YEARS]
    width = max(idx) + 1
    body, blank = [], 0
    for r in rows[h + 1:]:
        r = list(r) + [None] * (width - len(r))
        vals = [cell_text(r[i]).strip() for i in idx]
        if not vals[0]:
            blank += 1
            continue
        body.append(vals)
    write_csv(os.path.join(out, "fees-register.csv"),
              ["house_no", "name", "m_type", "status"] + [f"y{y}" for y in YEARS], body)
    print(f"fees register: {len(body)} rows (skipped {blank} with no house number) -> {out}/fees-register.csv")


if __name__ == "__main__":
    main()
