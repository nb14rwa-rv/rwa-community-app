"""Export the site-wise list to sites.csv (house_no,main_road,cross_road).
Usage: python scripts/export-sites.py <site_wise_list.xlsx> <outDir>
Sheet1 is used; the header row is the one containing 'House No'. 'Address' spans three columns:
main road, cross road, constant block string (ignored). Blank means empty (null in the seed).
"""
import os
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _xlsx_util import cell_text, find_header, write_csv  # noqa: E402


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src, out = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    rows = list(wb["Sheet1"].iter_rows(values_only=True))
    h = find_header(rows, "House No")
    hdr = [c.strip() if isinstance(c, str) else c for c in rows[h]]
    ih, ia = hdr.index("House No"), hdr.index("Address")
    body, blank = [], 0
    for r in rows[h + 1:]:
        r = list(r) + [None] * (ia + 3 - len(r))
        house = cell_text(r[ih])
        if not house:
            blank += 1
            continue
        body.append([house, cell_text(r[ia]), cell_text(r[ia + 1])])
    write_csv(os.path.join(out, "sites.csv"), ["house_no", "main_road", "cross_road"], body)
    print(f"sites: {len(body)} rows (skipped {blank} with no house number) -> {out}/sites.csv")


if __name__ == "__main__":
    main()
