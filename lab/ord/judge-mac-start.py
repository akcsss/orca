import json,random,sys
from statistics import median as med
s=json.load(open(sys.argv[1]+'/starts-warm.json')); N=int(sys.argv[2]); V=('main','copy1','copy2','pr','fresh'); out=[]
bad=[x for x in s if 'error' in x]; print('starts',len(s),'expected',N*15,'failed',len(bad),bad[:3])
for role in('backend','scanner','host'):
    d={v:{x['r']:x['ms'] for x in s if x['role']==role and x['name']==v and 'ms' in x} for v in V}
    whole=all(len(d[v])==N for v in V); m={v:med(d[v].values()) for v in V}
    base=[m[v] for v in V[:3]]; noise=max(base)-min(base); lim=max(noise,.02*m['main'])
    print(f"\n{role}: "+' '.join(f'{v} {m[v]:.2f}' for v in V)+f" ms | noise {noise:.2f} ({100*noise/m['main']:.1f}%) limit {lim:.2f}")
    for v in('pr','fresh'):
        q='INCOMPLETE' if not whole else 'UNANSWERED' if noise>.05*m['main'] else 'ok' if m[v]-m['main']<=lim else 'SLOWER'
        print(f"  {v} {m[v]-m['main']:+.2f} ms {q}")
        if v=='pr': out.append((role,q))
    rounds=sorted(set.intersection(*(set(d[v]) for v in V))); B=min(20,len(rounds)); rnd=random.Random(1); diffs={v:[] for v in V[1:]}
    for _ in range(10000):
        pick=[]
        while len(pick)<len(rounds):
            a=rnd.randrange(len(rounds)-B+1); pick+=rounds[a:a+B]
        pick=pick[:len(rounds)]; b=med([d['main'][r] for r in pick])
        for v in diffs: diffs[v].append(med([d[v][r] for r in pick])-b)
    for v,z in diffs.items():
        z.sort(); print(f"  {v}-main {m[v]-m['main']:+.2f} ms, 95% {z[250]:+.2f} to {z[9749]:+.2f} ms ({100*z[250]/m['main']:+.1f}% to {100*z[9749]/m['main']:+.1f}%)")
print('\nPR:','PASS' if all(q=='ok' for _,q in out) else f'NOT PASSED {[x for x in out if x[1]!="ok"]}')
