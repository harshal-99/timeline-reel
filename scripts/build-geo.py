#!/usr/bin/env python3
"""Build public/geo/{cities,airports}.json from GeoNames and OurAirports downloads.

    python3 scripts/build-geo.py <dir with cities1000.txt admin1CodesASCII.txt countryInfo.txt airports.csv>

Bundling these means place names are looked up on the user's device, with no geocoding request.
GeoNames is CC BY 4.0; OurAirports is public domain.
"""
import csv, json, os, sys, unicodedata
src, out = sys.argv[1], os.path.join(os.path.dirname(__file__), '..', 'public', 'geo')
SKIP = {'Rasapudipalem'}  # GeoNames gives this Visakhapatnam neighbourhood the whole city's population
rows = lambda n: (l.rstrip('\n').split('\t') for l in open(os.path.join(src, n), encoding='utf8') if not l.startswith('#'))
admin = {r[0]: r[1] for r in rows('admin1CodesASCII.txt')}
country = {r[0]: r[4] for r in rows('countryInfo.txt')}
fold = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s) if not unicodedata.combining(c)).lower()
regions, idx, cities = [], {}, []
for r in rows('cities1000.txt'):
    if r[7] in ('PPLX', 'PPLQ', 'PPLH', 'PPLW'): continue  # city districts, abandoned and historical places
    if r[2] in SKIP: continue
    key = (admin.get(f'{r[8]}.{r[10]}', ''), country.get(r[8], ''))
    if key not in idx: idx[key] = len(regions); regions.append(key)
    # local spelling when it is plain Latin, else the ASCII name
    name = r[1] if all(ord(c) < 0x180 for c in r[1]) and r[8] != 'IN' else r[2]
    cities.append([name, round(float(r[4]), 4), round(float(r[5]), 4), int(r[14] or 0), idx[key], r[3]])
cities.sort(key=lambda c: -c[3])
# other spellings people type (Bangalore, Alibaug), for places big enough to have been renamed
alias = {}
for i, c in enumerate(cities):
    names, own = c.pop().split(','), fold(c[0])
    if c[3] < 15000: continue
    more = sorted({fold(n) for n in names if n.isascii() and 4 <= len(n) <= 22 and n.replace(' ', '').replace('-', '').isalpha() and not (n.isupper() and len(n) < 5)} - {own}, key=len)
    more = [n for n in more if not n.startswith(own)][:14 if c[3] > 200000 else 6]
    if more: alias[i] = '|'.join(more)
json.dump({'regions': regions, 'cities': cities, 'alias': alias}, open(os.path.join(out, 'cities.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
air = [[a['iata_code'], round(float(a['latitude_deg']), 4), round(float(a['longitude_deg']), 4)]
       for a in csv.DictReader(open(os.path.join(src, 'airports.csv'), encoding='utf8'))
       if a['scheduled_service'] == 'yes' and a['iata_code'] and a['type'] in ('large_airport', 'medium_airport')]
json.dump(air, open(os.path.join(out, 'airports.json'), 'w'), separators=(',', ':'))
print(len(cities), 'places', len(regions), 'regions', len(air), 'airports')
