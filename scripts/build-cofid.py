"""
Builds src/data/cofid-data.json from the UK government's food composition dataset:

  McCance and Widdowson's "The Composition of Foods Integrated Dataset" (CoFID), 2019.
  Public Health England. Open Government Licence v3.0.
  https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid

Usage:  python3 scripts/build-cofid.py path/to/CoFID_2019.xlsx
Needs:  pip install openpyxl

Values are written per 100 g in the app's display units (g, mg or µg, as in
src/core/nutrients.ts). 'Tr' (trace) becomes 0; 'N' (present but unknown) is left out.
"""
import json
import re
import sys

import openpyxl

# app nutrient id -> (sheet, CoFID column code). Units already match the app's display units.
FIELDS = [
    ('kcal', '1.3 Proximates', 'KCALS'),
    ('protein', '1.3 Proximates', 'PROT'),
    ('carbs', '1.3 Proximates', 'CHO'),
    ('fat', '1.3 Proximates', 'FAT'),
    ('sugars', '1.3 Proximates', 'TOTSUG'),
    ('saturatedFat', '1.3 Proximates', 'SATFOD'),
    ('monounsaturatedFat', '1.3 Proximates', 'MONOFOD'),
    ('polyunsaturatedFat', '1.3 Proximates', 'POLYFOD'),
    ('omega3', '1.3 Proximates', 'TOTn3PFOD'),
    ('transFat', '1.3 Proximates', 'FODTRANS'),
    ('cholesterol', '1.3 Proximates', 'CHOL'),
    ('fibre', '1.3 Proximates', 'AOACFIB'),  # UK labels use AOAC fibre; NSP is the fallback
    ('alcohol', '1.3 Proximates', 'ALCO'),
    ('water', '1.3 Proximates', 'WATER'),
    ('sodium', '1.4 Inorganics', 'NA'),
    ('potassium', '1.4 Inorganics', 'K'),
    ('calcium', '1.4 Inorganics', 'CA'),
    ('magnesium', '1.4 Inorganics', 'MG'),
    ('phosphorus', '1.4 Inorganics', 'P'),
    ('iron', '1.4 Inorganics', 'FE'),
    ('copper', '1.4 Inorganics', 'CU'),
    ('zinc', '1.4 Inorganics', 'ZN'),
    ('chloride', '1.4 Inorganics', 'CL'),
    ('manganese', '1.4 Inorganics', 'MN'),
    ('selenium', '1.4 Inorganics', 'SE'),
    ('iodine', '1.4 Inorganics', 'I'),
    ('vitaminA', '1.5 Vitamins', 'RETEQU'),
    ('vitaminD', '1.5 Vitamins', 'VITD'),
    ('vitaminE', '1.5 Vitamins', 'VITE'),
    ('vitaminK', '1.5 Vitamins', 'VITK1'),
    ('thiamin', '1.5 Vitamins', 'THIA'),
    ('riboflavin', '1.5 Vitamins', 'RIBO'),
    ('niacin', '1.5 Vitamins', 'NIACEQU'),  # niacin equivalents, as UK labels use
    ('vitaminB6', '1.5 Vitamins', 'VITB6'),
    ('vitaminB12', '1.5 Vitamins', 'VITB12'),
    ('folate', '1.5 Vitamins', 'FOLT'),
    ('pantothenicAcid', '1.5 Vitamins', 'PANTO'),
    ('biotin', '1.5 Vitamins', 'BIOT'),
    ('vitaminC', '1.5 Vitamins', 'VITC'),
]


def value(v):
    """CoFID cell -> number, 0 for trace, None for unknown."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip()
    if s in ('', 'N'):
        return None
    if s == 'Tr':
        return 0.0
    s = s.strip('()')  # (estimated) values
    try:
        return float(s)
    except ValueError:
        return None


def sheet_rows(wb, name):
    rows = list(wb[name].iter_rows(values_only=True))
    codes = rows[1]  # second header row holds the column codes
    by_food = {}
    for r in rows[3:]:
        if r[0] and r[1]:
            by_food[str(r[0]).strip()] = r
    return codes, by_food


def compact(x):
    """Round to 3 significant figures to keep the file small."""
    if x is None:
        return None
    if x == 0:
        return 0
    r = float(f'{x:.3g}')
    return int(r) if r.is_integer() else r


def main(path):
    wb = openpyxl.load_workbook(path, read_only=True)
    sheets = {name: sheet_rows(wb, name) for name in {s for _, s, _ in FIELDS}}
    prox_codes, prox = sheets['1.3 Proximates']
    nsp_col = list(prox_codes).index('ENGFIB')
    foods = []
    for code, row in prox.items():
        name = re.sub(r'\s+', ' ', str(row[1])).strip()
        values = []
        for nid, sheet, col in FIELDS:
            codes, rows = sheets[sheet]
            r = rows.get(code)
            v = value(r[list(codes).index(col)]) if r else None
            if nid == 'fibre' and v is None:
                v = value(row[nsp_col])
            values.append(compact(v))
        if values[0] is None:  # no energy value: not usable
            continue
        foods.append([code, name, *values])
    foods.sort(key=lambda f: f[1].lower())
    out = {
        'source': "McCance and Widdowson's The Composition of Foods Integrated Dataset (CoFID) 2019, "
                  'Public Health England, Open Government Licence v3.0',
        'fields': [f[0] for f in FIELDS],
        'foods': foods,
    }
    with open('src/data/cofid-data.json', 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(foods)} foods written')


if __name__ == '__main__':
    main(sys.argv[1])
