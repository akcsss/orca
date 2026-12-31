import glob, json, statistics as s, sys
T = {2: 12.706, 3: 4.303, 4: 3.182, 5: 2.776, 6: 2.571}
def ci(d):
    h = T[len(d)] * s.stdev(d) / len(d) ** .5
    return s.mean(d), s.mean(d) - h, s.mean(d) + h
ARMS = ('node', 'node2', 'old', 'new', 'trim')
for arch in ('x64', 'arm64'):
    jobs = {}
    for f in sorted(glob.glob(f'{sys.argv[1]}/idle-{arch}-*/*/results.json')):
        r = {x['step']: x for x in json.load(open(f))['results']}
        if len(r) == 3 and all(x['ok'] for x in r.values()): jobs.setdefault(f.split('/')[-3], {})[f.split('/')[-2].split('-', 1)[1]] = r['memory idle, 5 terminals']['notes']
    full = [a for a in jobs.values() if set(ARMS) <= set(a)]
    print(f'##### {arch}: {len(full)} complete runners, sessions {[len(a) for a in jobs.values()]}')
    if len(full) < 2: print('UNANSWERED'); continue
    for l in ('idle60', 'idle390'):
        for part, key in (('service', 'pss'), ('service', 'own'), ('service', 'drop'), ('daemon', 'pss'), ('host', 'pss')):
            v = [{k: a[k][l][part][key] for k in ARMS} for a in full]
            base = lambda x: (x['node'] + x['node2']) / 2
            print(f'{l:8}{part:8}{key:5}' + ' '.join(f"{k} {s.mean(x[k] for x in v):.1f}" for k in ARMS))
            for n, d in (('old-node', [x['old'] - base(x) for x in v]), ('new-node', [x['new'] - base(x) for x in v]), ('trim-node', [x['trim'] - base(x) for x in v]), ('new-old', [x['new'] - x['old'] for x in v]), ('trim-new', [x['trim'] - x['new'] for x in v])):
                m, lo, hi = ci(d); w = ''
                if (l, part, key) == ('idle390', 'service', 'pss') and n in ('new-node', 'trim-node'):
                    noise = s.mean(abs(x['node'] - x['node2']) for x in v)
                    w = 'UNANSWERED' if len(full) < 3 or noise > 5 else 'PASS' if hi < -5 else 'FAIL' if lo > 0 else 'NO CLEAR SAVING'
                    w += f' (control {noise:.1f})'
                print(f'     {n:10}{m:+6.1f} [{lo:+.1f}, {hi:+.1f}] {w}')
