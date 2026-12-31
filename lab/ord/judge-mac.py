import json,sys
from statistics import median as med
d=sys.argv[1]; V=('main','copy1','copy2','pr','fresh'); bad=[]
R={v:[json.load(open(f'{d}/m-mac-{v}-{r}/result.json')) for r in range(5)] for v in V}
err=[(v,r,x['error'][:300]) for v in V for r,x in enumerate(R[v]) if 'error' in x]; print('failed rounds',err)
def judge(name,m,unit,floor,cap):
    base=[m[v] for v in V[:3]]; n=max(base)-min(base); lim=max(n,floor)
    print(f"{name:26}"+' '.join(f"{v} {m[v]:7.2f}" for v in V)+f" {unit} noise {n:.2f} limit {lim:.2f}",end='')
    for v in('pr','fresh'):
        q='UNANSWERED' if n>cap else 'ok' if m[v]-m['main']<=lim else 'HIGHER'
        print(f" | {v} {m[v]-m['main']:+.2f} {q}",end='')
        if v=='pr' and q!='ok': bad.append(name)
    print()
if not err:
    for w,cap in(('started',1),('worked',3)):
        for k in('foot','rss'):
            judge(f'{w} {k}',{v:med(sum(p[k] for p in x[w].values()) for x in R[v]) for v in V},'MB',.2,cap)
        for role in R['main'][0][w]: print('   ',w,role,{v:tuple(round(med(x[w][role][k] for x in R[v]),1) for k in('foot','rss')) for v in V})
st=json.load(open(f'{d}/starts-warm.json')); e=[x for x in st if 'error' in x]; print('failed starts',e[:3])
for role in('backend','scanner','host'):
    m={v:med(x['ms'] for x in st if x['role']==role and x['name']==v and 'ms' in x) for v in V}
    judge(f'warm start {role}',m,'ms',.02*m['main'],.05*m['main'])
print('PR:', 'PASS' if not bad and not err and not e else f'NOT PASSED {bad}')
