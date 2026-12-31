"""reader-check.py: stop unless macmem.py agrees with ps and footprint on an idle node process."""
import json,os,re,subprocess as s,sys,time
U={'B':1,'bytes':1,'KB':2**10,'MB':2**20,'GB':2**30}
def foot(text):
    m=re.search(r'phys_footprint:\s*([\d.,]+)\s*(bytes|[KMG]?B)\b',text) or re.search(r'Footprint:\s*([\d.,]+)\s*(bytes|[KMG]?B)\b',text)
    if not m: sys.exit('STOP: cannot read footprint output:\n'+text[:3000])
    return float(m[1].replace(',',''))*U[m[2]]/2**20, U[m[2]]/2**20
def main():
    c=s.Popen(['node','-e','globalThis.b=Buffer.alloc(60<<20,1);setInterval(()=>{},1e6)']); bad=[]
    try:
        time.sleep(5); here=os.path.dirname(os.path.abspath(__file__))
        read=lambda:json.loads(s.check_output(['python3','-I',here+'/macmem.py',str(c.pid)]))[str(c.pid)]
        a=read(); rss=int(s.check_output(['ps','-o','rss=','-p',str(c.pid)]))/1024
        f=s.run(['sudo','footprint','-f','bytes','-p',str(c.pid)],capture_output=True,text=True)
        if f.returncode: f=s.run(['sudo','footprint','-p',str(c.pid)],capture_output=True,text=True)
        size,unit=foot(f.stdout+f.stderr); b=read()
        for k,v,tol in(('rss',rss,.5),('foot',size,max(.5,unit))):
            ok=min(a[k],b[k])-tol<=v<=max(a[k],b[k])+tol
            print(f'{k}: reader {a[k]:.2f} then {b[k]:.2f} MB, system tool {v:.2f} MB, allowed {tol:.2f}: {"agree" if ok else "DISAGREE"}')
            if not ok: bad.append(k)
    finally: c.kill()
    if bad: sys.exit(f'STOP: memory reader disagrees on {bad}')
if __name__=='__main__': main()
