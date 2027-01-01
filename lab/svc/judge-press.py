"""judge-press.py DIR: RULE-press.md over the downloaded results."""
import glob, json, re, statistics as S, sys
T = {2: 12.71, 3: 4.303, 4: 3.182, 5: 2.776, 6: 2.571}
data, lost = {}, []
for f in glob.glob(sys.argv[1] + '/press-*/*/results.json'):
    _, chip, rnd, arm = re.search(r'(press)-(\w+)-(\d+)/\d+-(\w+)/', f).groups()
    st = {r['step']: r for r in json.load(open(f))['results']}
    for k, r in st.items():
        if not r['ok']: lost.append((chip, rnd, arm, k, r.get('error', '')[:150]))
    data.setdefault((chip, rnd), {})[arm] = st
print('runners', {k: sorted(v) for k, v in sorted(data.items())}); print('failed steps', lost)
def iv(x):
    if len(x) < 2: return None
    m = S.mean(x); h = T[len(x)] * S.stdev(x) / len(x) ** .5
    return m, m - h, m + h
def line(name, get, chips, judge):
    rows = {}
    for (c, r), a in sorted(data.items()):
        if c not in chips: continue
        try: rows[c, r] = {k: get(a[k]) for k in ('node', 'node2', 'bun', 'bun2')}
        except (KeyError, IndexError, TypeError): print('   missing', name, c, r)
    v = list(rows.values())
    if len(v) < 2: return print(name, chips, 'NO ANSWER')
    d = iv([(x['bun'] + x['bun2'] - x['node'] - x['node2']) / 2 for x in v]); cn = iv([x['node2'] - x['node'] for x in v]); cb = iv([x['bun2'] - x['bun'] for x in v])
    n, b = S.mean([(x['node'] + x['node2']) / 2 for x in v]), S.mean([(x['bun'] + x['bun2']) / 2 for x in v])
    f = lambda i: f'{i[0]:+.1f} [{i[1]:+.1f}, {i[2]:+.1f}]'
    print(f"{name:42}{'+'.join(chips):12} node {n:7.1f}  bun {b:7.1f}  diff {f(d)}  controls {f(cn)} / {f(cb)}  n={len(v)}  {judge(d, cn, cb, n)}")
side = lambda d: 'BETTER' if d[2] < 0 else 'WORSE' if d[1] > 0 else ''
whole = lambda d, cn, cb, n: side(d) if side(d) and abs(d[0]) > max(abs(cn[0]), abs(cb[0])) else 'NO CLEAR DIFFERENCE'
left = lambda d, cn, cb, n: side(d) if side(d) and abs(d[0]) >= 5 else 'NO CLEAR DIFFERENCE'
shown = lambda *a: 'shown'
def price(lim):
    def j(d, cn, cb, n):
        l = lim(n)
        if max(abs(cn[0]), abs(cb[0])) > l: return 'UNANSWERED (control)'
        return 'WORSE' if d[1] > l else 'NO NOTICEABLE PRICE' if d[2] < l else 'UNANSWERED'
    return j
N = lambda s, k: (lambda st: st[k] if st[k]['ok'] else None)(s)['notes']
chips = ('x64', 'arm64')
print('\n== question 1: every Orca program, shared pages once (MB)')
for k, name in (('rest', 'rest'), ('second session', 'rest, 2 min'), ('helpers running', 'helpers running'), ('helpers, 7 minutes later', 'helpers, 7 min later')):
    for c in chips:
        line(name + ': total', lambda s: N(s, k)['all']['ram'] + N(s, k)['all']['swap'], (c,), whole if k in ('rest', 'helpers running') else shown)
        for p in ('own', 'electron', 'runtime'): line('    ' + p, lambda s: N(s, k)['all'][p], (c,), shown)
        line('    service alone', lambda s: N(s, k)['service']['ram'], (c,), shown)
print('\n== question 2: what is left (MB)')
at = lambda s, k: N(s, k)['start'] if k.startswith('cap') else N(s, k)['left'][-1]
for k in ('cap 700', 'cap 550', 'cap 400', 'service squeezed', 'everything squeezed'):
    j = shown if k == 'cap 700' else left
    for c in chips:
        sv = (lambda s: at(s, k)) if k == 'service squeezed' else (lambda s: at(s, k)['service'])
        line(k + ': service keeps', lambda s: sv(s)['ram'], (c,), j); line('    service in swap', lambda s: sv(s)['swap'], (c,), shown)
        if k != 'service squeezed':
            line('    group swap', lambda s: at(s, k)['group']['swap'], (c,), j); line('    whole app keeps', lambda s: at(s, k)['all']['ram'], (c,), shown)
print('\n== question 2: price (ms)')
big = lambda v: [20000 if x < 0 else x for x in v]
for k in ('use, enough memory', 'cap 700', 'cap 550', 'cap 400', 'service squeezed', 'everything squeezed'):
    for what, lim in (('first', lambda n: 100), ('next', lambda n: max(3, n / 10)), ('terminal', lambda n: 100)):
        j = price(lim) if k not in ('use, enough memory', 'cap 700') else shown
        for cs in (chips, ('x64',), ('arm64',)): line(f'{k}: {what}', lambda s: S.median(big(N(s, k)[what])), cs, j if cs == chips else shown)
    for what in ('first', 'terminal'): line(f'    very first {what}', lambda s: big(N(s, k)[what])[0], chips, shown)
print('\n== undrawn keys'); tot = {}
for a in data.values():
    for arm, st in a.items():
        for k, r in st.items():
            if 'undrawn' in r['notes']: tot.setdefault((arm[:4].rstrip('2'), k), []).append(r['notes']['undrawn'])
for k, v in sorted(tot.items()): print(k, sum(v), 'in', len(v), 'sessions')
print('oom', {re.sub(r'.*(oom_kill \d+).*', r'\1', r['notes']['oom']) for a in data.values() for st in a.values() for r in st.values() if 'oom' in r['notes']})
