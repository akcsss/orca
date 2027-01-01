// Loaded before the app or the service. Lets agent and credential programs run only from the test's own bin folder; counts what it turned away.
const fs=require('fs'),cp=require('child_process'),p=require('path'),h=process.env.FIXTURE_ROOT,bin=h+'/bin/'
const note=x=>fs.appendFileSync(h+'/events',JSON.stringify({at:Date.now(),...x})+'\n')
const CRED=new Set(['security','gdbus','secret-tool','dbus-send','busctl','kwallet-query','keyctl','pass']),AG=new Set(fs.readFileSync(h+'/agents','utf8').trim().split(/\s+/))
globalThis.__qaGuard=true
function check(file,env){const f=String(file),n=p.basename(f);if(!CRED.has(n)&&!AG.has(n))return f
 let r=f;if(!f.includes('/'))r=String(env?.PATH??process.env.PATH).split(':').map(x=>p.join(x,f)).find(x=>fs.existsSync(x))??f
 const own=r.startsWith(bin);note({lookup:n,kind:CRED.has(n)?'credentials':'agent',own});return own?f:bin+n}
const o=cp.ChildProcess.prototype.spawn
cp.ChildProcess.prototype.spawn=function(x){const env=x.envPairs&&{PATH:x.envPairs.find(v=>v.startsWith('PATH='))?.slice(5)};x.file=check(x.file,env)
 const j=(x.args||[]).slice(1).join(' ');const login=/auth login/.test(j)||/cli_auth_credentials_store=file/.test(j)&&(/\blogin\b/.test(j)||/features\.plugins=false app-server$/.test(j)),r=o.call(this,x);if(login)note({loginSpawn:p.basename(String(x.file)),pid:this.pid});return r}
for(const k of ['spawnSync','execFileSync']){const q=cp[k];cp[k]=function(f,...a){return q.call(this,check(f,a.find(v=>v?.env)?.env),...a)}}
require('module').syncBuiltinESMExports()
// A source build ends itself when its starting shell goes away, which would end every relaunched copy. A packaged app has no such watch.
Object.defineProperty(process,'ppid',{value:1})
if(fs.existsSync(h+'/as-packaged')){const once=process.once;process.once=function(s,...a){return s==='SIGTERM'||s==='SIGINT'?this:once.call(this,s,...a)}}
// Every app copy gets a debugging port of its own, so a sign-in that outlives the app cannot sit on it.
if(process.versions.electron&&process.type==='browser'){const i=require('inspector');i.open(0,'127.0.0.1');fs.writeFileSync(h+'/insp.tmp',JSON.stringify({pid:process.pid,port:+new URL(i.url()).port}));fs.renameSync(h+'/insp.tmp',h+'/insp')}

// Every system notification the app asks for, as it asks for it.
if(process.versions.electron&&process.type==='browser')setImmediate(()=>{try{const {Notification}=require('electron'),P=Notification.prototype,o=P.show
 P.show=function(){note({notice:true,title:this.title,subtitle:this.subtitle||undefined,body:this.body});try{this.once('show',()=>note({noticeShown:this.title}));this.once('failed',(_,e)=>note({noticeFailed:this.title,why:String(e)}))}catch(e){note({noticeListen:e.message})}return o.call(this)}
 note({noticeHook:P.show!==o})}catch(e){note({noticeHook:e.message})}})
