#!/usr/bin/env python3
"""Maakt plekken.js: parkeergarages en P+R-terreinen met locatie en tarief.

Locaties en namen komen uit de open data van de RDW. De RDW-prijzen van garages zijn grotendeels van
2013 tot 2021 en worden daarom alleen gebruikt als ze vanaf 2024 gelden. Actuele prijzen staan hieronder,
overgenomen van gemeenten en exploitanten. Verversen: bedragen nalopen, PEILDATUM aanpassen, draaien:
    python3 plekken-maken.py
"""
import collections, concurrent.futures as cf, datetime, json, math, re, urllib.parse, urllib.request

PEILDATUM = '2026-12-25'
VERS_VANAF = '2024'

# id: (stap in minuten, bedrag, dagmaximum, extra). 'tot': de exploitant noemt een bandbreedte, dit is de bovenkant.
# 'avond': [van, tot, maximum]; 'nacht': [van, tot, stap, bedrag].
Q = lambda stap, bedrag, dag=0, **x: (stap, bedrag, dag, x)
GARAGES = {
    # q-park.nl
    '363_NIEUWD': Q(15, 3.75, 65, tot=1), '363_KALV': Q(20, 3, 95), '363_MUS': Q(15, 3.5, 60, tot=1), '363_WATERL': Q(15, 3.5, 65, tot=1),
    '363_ACNTRL': Q(15, 3.75, 65, tot=1), '363_BIJENK': Q(15, 3.5, 65, tot=1), '363_EUROP': Q(15, 2.6, 55, tot=1), '363_HEINK': Q(15, 2.6, 60),
    '599_COOL': Q(15, 1.6, 30, tot=1), '599_KOOP': Q(15, 1.5, 32), '599_WEENA': Q(17, 1.5, 32), '599_WEST': Q(15, 1.5, 32.5),
    '599_SCHIE': Q(24, 1, 23), '599_BIJENK': Q(15, 1.6, 30, tot=1), '599_RIJNH': Q(15, 1, 25),
    '518_CNTRM': Q(15, 1.7, 33, tot=1), '518_GRTMRK': Q(15, 2.4, 40, tot=1), '518_SPUI': Q(20, 2, 37), '518_LUTHB': Q(15, 1.7, 33, tot=1),
    '518_NOORDE': Q(15, 2.2, 0, tot=1), '518_MUZEN': Q(21, 2, 36, avond=[18, 6, 15]), '518_MALIE': Q(26, 2, 33), '518_TOREN': Q(15, 2, 30, tot=1, avond=[18, 6, 15]),
    '344_LAVIE': Q(15, 2, 52.5, tot=1),
    '935_VRIJT': Q(16, 1.5, 35), '935_OLVP': Q(25, 1.5, 28.5), '935_BASSIN': Q(25, 1.5, 28.5), '935_MOSAE': Q(25, 1.5, 28.5),
    '772_HEUVEL': Q(15, 1.4, 27.5, tot=1), '772_CNTRAD': Q(15, 1.4, 25, tot=1), '772_STADH': Q(15, 1.4, 25, tot=1), '772_WDAME': Q(30, 2, 26),
    # interparking.nl
    '344_P1': Q(11, .95, 40), '344_P2': Q(11, .95, 40), '344_P3': Q(11, .95, 40), '344_P4': Q(11, .95, 40), '344_P5': Q(10, 1.2, 45, tot=1),
    '599_MAR': Q(20, 1.8, 35), '599_LIJN': Q(20, 1.75, 35), '599_RED': Q(30, 2, 26),
    '363_IJDO': Q(20, 2.75, 50), '363_IJBU': Q(30, 1, 7.5, tot=1), '363_ORAN': Q(60, 2.4, 20), '363_BANK': Q(15, 3.25, 80), '363_OLYM': Q(12, 1, 50),
    # utrecht.nl/parkeertarieven, 2027
    '344_SPRI': Q(1, 7.38 / 60, 73.8),
    # parkerendelft.com, per 1 januari 2027
    '503_MARK': Q(15, .86, 20.6), '503_ZUID': Q(15, .91, 21.85), '503_PHOE': Q(15, .91, 36.4),
}
STAD = Q(14, 1, 42, nacht=[22, 6, 28, 1])  # Stadsgarages Centrum, tarievenbesluit Rotterdam 2027 (gmb-2026-590771)
GARAGES_EXTRA = [  # staan niet (met locatie) in de RDW-data
    ('Museumpark', 51.91372, 4.47036, STAD), ('Schouwburgplein 1', 51.92046, 4.47382, STAD), ('Schouwburgplein 2', 51.92204, 4.47049, STAD),
    ('Erasmusbrug', 51.91139, 4.48225, STAD), ('WTC Beursplein', 51.92106, 4.48177, Q(15, 1.5, 40)),
    ('Nieuwe Binnenweg', 51.91102, 4.45297, Q(18, .5, 17)),
    ('Kruisstraat', 52.09379, 5.1293, Q(1, 4.85 / 60, 48.48)), ('Kop van Lombok', 52.09252, 5.10396, Q(1, 3.71 / 60, 37.08)),
    ('Croeselaan', 52.08854, 5.10586, Q(1, 5.26 / 60, 52.63)),
    ('Prinsenhof', 52.01448, 4.35015, Q(15, .86, 20.6)), ('IJ-oever Centrum', 52.37725, 4.91841, Q(30, 2.75, 45)),
    # haarlem.nl/parkeergarages
    ('Raaks', 52.38149, 4.62922, Q(1, 4.5 / 60, 37.8)), ('Houtplein', 52.37496, 4.63194, Q(1, 4.5 / 60, 37.8)), ('De Kamp', 52.37697, 4.63659, Q(1, 4.5 / 60, 37.8)),
    ('Appelaar', 52.38025, 4.63937, Q(1, 5.2 / 60, 43.3, avond=[23, 8, 5])), ('Dreef', 52.37204, 4.63041, Q(1, 3.4 / 60, 18.9, avond=[19, 8, 4.4])),
    ('Cronjé', 52.39445, 4.63856, Q(1, 2.2 / 60, 18.9, avond=[19, 8, 4.4])),
]

# NS P+R-tarieven per 1 december 2026: (uur, dag, reizigers, extra). 'we': uur en dag in het weekend, 'dd': reizigers op di en do.
NS = {
    '361_KRUS': (3.15, 14.5, 5.5), '484_PRSACH': (2.1, 8.5, 2.5), '307_PRBARC': (2.7, 15, 7), '307_PIET': (2.7, 15, 7), '363_PRCOM': (2.39, 14, 7),
    '200_LAAN': (3.5, 18, 6.5), '106_STAT': (3, 15, 3, {'dd': 5}), '748_PRPARA': (1.95, 7.5, 5), '375_PRMEER': (1.4, 6.5, 0), '757_SALM': (.85, 5, 2),
    '758_PRSTA': (3.4, 18.5, 6.5), '758_STAT': (4, 22.5, 6.5), '796_MAGI': (4.5, 23.5, 7, {'we': [2.2, 12]}), '796_PRMAY': (4.65, 26, 7, {'we': [2.2, 12]}),
    '518_PRYPE': (2.5, 10, 4), '518_PRNOI': (3.8, 21.5, 7.5), '150_PRHAND': (2.9, 11.5, 4, {'we': [1.95, 8]}), '505_PRMARK': (2.2, 9.75, 3, {'dd': 5}),
    '437_STAT': (3.49, 19, 7), '772_PRFUUT': (2.7, 12.5, 4.5), '512_STAT': (1.49, 7, 2), '14_PRCASCA': (3.8, 22, 4.5), '2199_HWZB': (1.55, 9, 2.5),
    '397_PRROEM': (2.5, 11, 4.5), '74_PRSTAT': (1.6, 8.5, 3, {'dd': 5}), '917_PARA': (1.49, 7.5, 4), '794_PRSMAL': (.99, 6, 4), '164_PRINDU': (2.19, 10.5, 4, {'we': [1.9, 10]}),
    '80_PRWIJNH': (1.55, 8.75, 4), '935_PRMEER': (2.95, 18.5, 6.5), '935_PRPARA': (2.95, 18.5, 6.5), '687_SEGEER': (2, 9.5, 0), '425_SLOCHT': (1.3, 7, 2.5),
    '268_HESE': (1.5, 8.5, 4), '824_SPOOR': (1.4, 7.5, 0), '828_PRGAS': (1.99, 8.5, 4, {'we': [1.8, 8.5]}), '957_PRGODS': (2.25, 13, 5, {'we': [1.7, 6]}),
    '957_PRVEEL': (2.25, 13, 5, {'we': [1.7, 6]}), '1674_STAPL': (2.59, 15, 3, {'dd': 5}), '1674_STAT': (2.59, 15, 3, {'dd': 5}), '599_PROV': (3.2, 20, 9),
    '606_PRHORV': (3, 10, 5.5), '1883_PRTRA': (2.57, 11.5, 4.5), '1900_PRSNE': (.99, 4, 0), '988_PARA': (1.65, 8, 4.5), '632_PRSPOO': (2.2, 11.5, 0),
    '479_PRPRO': (3.55, 14.5, 6.5, {'we': [3.1, 12]}), '301_PRLIJM': (2, 10, 4.5), '642_WPARA': (1.49, 9, 0), '193_PRHANZ': (2.6, 14, 6.5),
}
PENR_EXTRA = [
    ('P+R Noord', 52.40415, 4.93422, {'s': 'adam', 'max': 96}), ('P+R Berlijnplein', 52.09769, 5.06902, {'s': 'utr', 'p': 2.5, 'uur': 3, 'dag': 30.03}),
    ('P+R Diemen', 52.34503, 4.96431, {'s': 'ns', 'uur': 2, 'dag': 8.5, 'reis': 2.5}), ('P+R Driebergen-Zeist', 52.06468, 5.25943, {'s': 'ns', 'uur': 1.3, 'dag': 8, 'reis': 4.5}),
    ('P+R Enschede', 52.22065, 6.87463, {'s': 'ns', 'uur': 2.05, 'dag': 9.5, 'reis': 4.5}), ('P+R Valkenburg', 50.87011, 5.83005, {'s': 'ns', 'uur': 1.39, 'dag': 7, 'reis': 2}),
    ('P+R Venlo', 51.36496, 6.1724, {'s': 'ns', 'uur': 2.55, 'dag': 12, 'reis': 4.5}),
]
PENR = {  # gemeentelijke regelingen: amsterdam.nl, p1.nl en het tarievenbesluit Rotterdam 2027
    **{k: {'s': 'adam', 'max': 96} for k in ('363_PRBO', '363_PROL', '363_PRSL', '363_PRZE', '363_PRZ2', '363_PRAR')}, '363_PRRAI': {'s': 'adam', 'max': 24},
    'WESTRAVEN': {'s': 'utr', 'p': 3, 'uur': 3, 'dag': 15.02}, 'PAPENDORP': {'s': 'utr', 'p': 3, 'uur': 3, 'dag': 15.02}, 'DE UITHOF': {'s': 'utr', 'p': 3, 'uur': 2.5, 'dag': 15},
    '599_KRAL': {'s': 'rdam', 'vrij': 24}, '599_PRSL': {'s': 'rdam', 'vrij': 24}, '599_PRAL': {'s': 'rdam', 'vrij': 72}, '599_MPLEIN': {'s': 'rdam', 'vrij': 72},
}
FOUT = {'297_STN', '297_STW', '297_STZ', '994_SPOOR', '518_PRPBS', '983_PRKALD'}  # verkeerde locatie in de RDW-data
FOUT_BEGIN = ('1954_',)

def rdw(id, **q):
    q = {'$limit': 50000, **{'$' + k: v for k, v in q.items()}}
    r = urllib.request.Request(f'https://opendata.rdw.nl/resource/{id}.json?' + urllib.parse.urlencode(q), headers={'User-Agent': 'trein-of-auto'})
    return json.load(urllib.request.urlopen(r, timeout=60))

def ovfietsen():  # uitgiftepunten van OV-fiets, via OVapi
    r = urllib.request.Request('https://gbfs.openov.nl/ovfiets/station_information.json', headers={'User-Agent': 'trein-of-auto'})
    s = json.load(urllib.request.urlopen(r, timeout=60))['data']['stations']
    return sorted({(round(float(x['lat']), 4), round(float(x['lon']), 4)) for x in s if 50.7 < float(x['lat']) < 53.6})

def main():
    nu = datetime.date.today().strftime('%Y%m%d'); key = lambda r: (r['areamanagerid'], r['areaid'])
    loopt = lambda r, van, tot: r.get(van, '0')[:8] <= nu < (r.get(tot) or '9')[:8].ljust(8, '9')
    with cf.ThreadPoolExecutor(4) as p:
        F = dict(R=p.submit(rdw, 'qtex-qwd8', where="usageid in('GARAGEP','PARKRIDE')"), N=p.submit(rdw, 'adw6-9hsg', select='areamanagerid,areaid,areadesc'),
                 G=p.submit(rdw, 'nsk3-v9n7', select='areamanagerid,areaid,areageometryastext', where="starts_with(areageometryastext,'POINT')"),
                 K=p.submit(rdw, 't5pc-eb34'), K2=p.submit(rdw, '6wzd-evwu'), IO=p.submit(rdw, 'c653-u9z2'), GP=p.submit(rdw, 'k3dr-ge3w', where="locationreferencetype='I-O'"),
                 T=p.submit(rdw, 'ixf8-gtwq', select='areamanagerid,regulationid,farecalculationcode', where=f"daytimeframe='DINSDAG' AND enddatetimeframe>'{nu}'"), D=p.submit(rdw, '534e-5vdg'))
        F = {k: v.result() for k, v in F.items()}
    naam = {key(r): r.get('areadesc', '') for r in F['N']}
    punt = {key(r): tuple(map(float, re.findall(r'[\d.]+', r['areageometryastext'])[:2])) for r in F['G']}
    for r in F['K'] + F['K2']: punt.setdefault(key(r), (float(r['location']['longitude']), float(r['location']['latitude'])))
    gp = {r['locationreference']: (float(r['longitude']), float(r['latitude'])) for r in F['GP'] if r.get('longitude')}
    for r in F['IO']:
        q = gp.get(r['entranceexitid'])
        if q and 3 < q[0] < 8 and r.get('vehicleentrance') != '0': punt.setdefault(key(r), q)
    codes, delen = collections.defaultdict(set), collections.defaultdict(list)
    for t in F['T']:
        if t.get('farecalculationcode'): codes[t['areamanagerid'], t['regulationid']].add(t['farecalculationcode'])
    for d in F['D']:
        if loopt(d, 'startdatefarepart', 'enddatefarepart'): delen[d['areamanagerid'], d['farecalculationcode']].append(d)
    regels = {'GARAGEP': collections.defaultdict(list), 'PARKRIDE': collections.defaultdict(list)}
    for r in F['R']:
        if loopt(r, 'startdatearearegulation', 'enddatearearegulation'): regels[r['usageid']][key(r)].append(r['regulationid'])
    tarief = lambda a, regs: [d for g in regs for c in codes.get((a[0], g), ()) for d in delen.get((a[0], c), ())]
    schoon = lambda n: re.sub(r'\s+', ' ', re.sub(r' Parkeerkelder$', '', re.sub(r'^(Parkeergarage|parkeergarage|Garage|[A-Z][A-Z \'-]+?\s?-\s?(?=[A-Zd]))\s*', '', re.sub(r'\s*\([^)]*\)?', '', n)).replace('\ufffd', 'e'))).strip() or n
    meter = lambda a, b: math.hypot((a[1] - b[1]) * math.cos(math.radians(a[0])) * 111320, (a[0] - b[0]) * 111320)

    garages = []
    def tar(t): return [[[0, 999999, round(t[1], 5), t[0]]], t[2], t[3]]
    gebruikt = set()
    for a, regs in sorted(regels['GARAGEP'].items(), key=lambda x: x[0][0] != '2448'):  # 2448 is Q-Park; die gaat voor bij een dubbele code
        if a not in punt or not (50.7 < punt[a][1] < 53.6 and 3.3 < punt[a][0] < 7.3): continue
        t = None; ds = tarief(a, regs)
        if a[1] in GARAGES and a[1] not in gebruikt: t = tar(GARAGES[a[1]]); gebruikt.add(a[1])
        elif ds and max(d['startdatefarepart'] for d in ds)[:4] >= VERS_VANAF:  # alleen eenduidige, verse tarieven
            kort = sorted([int(d['startdurationfarepart']), int(d['enddurationfarepart']), round(float(d['amountfarepart']), 5), int(d['stepsizefarepart'])] for d in ds if int(d['stepsizefarepart']) <= 120)
            dag = [float(d['amountfarepart']) for d in ds if int(d['stepsizefarepart']) == 1440 and float(d['amountfarepart']) > 0]
            if kort and any(k[2] for k in kort) and len({k[0] for k in kort}) == len(kort) and kort[0][0] == 0 and max(k[2] * 60 / k[3] for k in kort) <= 15: t = [kort, min(dag, default=0), {}]
        x, y = punt[a]; garages.append([schoon(naam.get(a, a[1])), round(y, 5), round(x, 5), t])
    garages += [[n, la, lo, tar(t)] for n, la, lo, t in GARAGES_EXTRA]
    # Dezelfde garage staat soms dubbel (oude en nieuwe exploitant): houd de versie met prijs.
    woord = lambda n: {w for w in re.findall(r'[a-zà-ÿ0-9]{3,}', n.lower()) if w not in ('parkeergarage', 'garage', 'centrum', 'parking')}
    garages.sort(key=lambda g: (not g[3], g[0])); uniek = []
    for g in garages:
        if any((m := meter(g[1:3], u[1:3])) < 40 and not g[3] or m < 350 and woord(g[0]) and woord(g[0]) & woord(u[0]) and not (g[3] and u[3]) for u in uniek): continue
        uniek.append(g)

    penr = []
    for a, regs in regels['PARKRIDE'].items():
        i = a[1]
        if a not in punt or i in FOUT or i.startswith(FOUT_BEGIN): continue
        x, y = punt[a]; n = re.sub(r'^(P ?[&+] ?R|PenR)([- ]terrein|(?= |-))?\s*(Station\b(?= \w))?\s*', '', schoon(naam.get(a, i)), flags=re.I).strip(' ,-')
        m = re.search(r'\(([^)]*)\)\s*$', naam.get(a, '')); pl = m.group(1).split(',')[-1].strip() if m else ''
        if pl and pl.lower() not in n.lower() and not i.startswith('363_') and not i.startswith('599_'): n = f'{pl}, {n}'
        ds = tarief(a, regs)
        if i in NS: u, d, r, *x2 = NS[i]; t = {'s': 'ns', 'uur': u, 'dag': d, 'reis': r, **(x2[0] if x2 else {})}
        elif i in PENR: t = PENR[i]
        elif ds and all(float(d['amountfarepart']) == 0 for d in ds) and 'arpool' not in n: t = {'s': 'gratis'}
        else: continue
        penr.append(['P+R ' + n, round(y, 5), round(x, 5), t])
    penr += [list(p) for p in PENR_EXTRA]
    penr.sort(key=lambda p: (p[3]['s'] == 'gratis', p[0])); goed = []
    for p in penr:
        if any(meter(p[1:3], u[1:3]) < (250 if p[3]['s'] == 'gratis' and u[3]['s'] != 'gratis' else 60) for u in goed): continue
        goed.append(p)

    rij = lambda l: '[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in l) + '\n]'
    fietsen = ovfietsen()
    open('plekken.js', 'w').write(f"""// Gemaakt door plekken-maken.py; niet met de hand aanpassen. Locaties: RDW open data. Prijzen: gemeenten en exploitanten.
export const PEILDATUM = '{PEILDATUM}';
// Garage: naam, lat, lon, tarief of null. Tarief: [vanaf, tot en met, bedrag, stap in minuten], dagmaximum, bijzonderheden.
export const GARAGES = {rij(sorted(uniek, key=lambda g: (g[1], g[2])))};
// P+R: naam, lat, lon, regeling (zie penr.js).
export const PENR = {rij(sorted(goed, key=lambda g: (g[1], g[2])))};
// Uitgiftepunten van OV-fiets: lat, lon.
export const OVFIETS = {json.dumps(fietsen, separators=(',', ':'))};
""")
    print('OV-fiets', len(fietsen), '| garages', len(uniek), 'met prijs', sum(bool(g[3]) for g in uniek), '| P+R', len(goed), collections.Counter(p[3]['s'] for p in goed))
    print('niet gevonden:', sorted(set(GARAGES) - gebruikt), sorted((set(NS) | set(PENR)) - {a[1] for a in regels['PARKRIDE'] if a in punt}))

if __name__ == '__main__': main()
