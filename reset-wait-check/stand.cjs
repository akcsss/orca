// Stand-in claude and codex: invented accounts, loopback only. One outer program and one helper, like the real ones.
const fs=require('fs'),p=require('path'),cp=require('child_process'),e=process.env
const me=p.basename(process.argv[1]),h=p.dirname(p.dirname(process.argv[1])),args=process.argv.slice(2),has=x=>args.includes(x),on=f=>fs.existsSync(h+'/'+f)
const log=x=>fs.appendFileSync(h+'/events',JSON.stringify({at:Date.now(),cli:me,...x})+'\n')
if(has('--version')){console.log(me==='codex'?'codex-cli 0.177.3':'2.1.354 (Claude Code)');process.exit()}
if(on('stubborn'))for(const s of ['SIGTERM','SIGINT','SIGHUP'])process.on(s,()=>log({ignored:s,pid:process.pid}))
setTimeout(()=>process.exit(8),150000)
const inner=has('--inner'),rpc=has('app-server'),login=me==='claude'?args[0]==='auth'&&args[1]==='login':has('login')&&!has('status')
if(me==='claude'?!e.CLAUDE_CONFIG_DIR:!e.CODEX_HOME)process.exit(9)
const d=me==='claude'?e.CLAUDE_CONFIG_DIR:e.CODEX_HOME;if(!p.resolve(d).startsWith(h+'/'))process.exit(9)
const again=/reauth/.test(d),enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const approved=f=>{const t=setInterval(()=>{let v;try{v=fs.readFileSync(h+'/approve','utf8');fs.unlinkSync(h+'/approve')}catch{return}clearInterval(t);f(v)},20)}
const linger=()=>{try{return +fs.readFileSync(h+'/linger','utf8')}catch{return 0}}
if(args[0]==='--helper'){setInterval(()=>{},1e6)}
else if(me==='claude'){
 if(!login)process.exit(1)
 const kid=cp.spawn(process.execPath,[process.argv[1],'--helper'],{stdio:'ignore'});log({start:true,way:e.BROWSER&&/orca-sign-in-browser/.test(e.BROWSER)?'link':'browser',pid:process.pid,kid:kid.pid})
 const end=c=>{kid.kill('SIGKILL');process.exit(c)}
 const url='https://claude.com/cai/oauth/authorize?state=s'+process.pid
 console.log('Opening browser to sign in...\nIf the browser did not open, visit: https://claude.com/cai/oauth/authorize?code=true&state=s'+process.pid+'\n')
 if(e.BROWSER)cp.spawn(e.BROWSER,[url+'&redirect_uri='+encodeURIComponent('http://localhost:43111/callback')],{stdio:'ignore'}).on('error',()=>{}).on('exit',()=>log({link:true}));else log({link:true})
 const save=tag=>{const id='qa-'+tag
  fs.writeFileSync(d+'/.claude.json',JSON.stringify({oauthAccount:{emailAddress:'Example '+tag,accountUuid:id,organizationUuid:'org-'+tag,organizationName:'Example'}}))
  fs.writeFileSync(d+'/.credentials.json',JSON.stringify({claudeAiOauth:{accessToken:'invented-saved-'+tag+'-'+Date.now(),refreshToken:'invented-'+Date.now(),expiresAt:Date.now()+864e5,scopes:['user:inference'],subscriptionType:'max'}}))
  log({wrote:true});setTimeout(()=>{log({success:true});end(0)},linger())}
 process.stdin.on('data',b=>{const t=b.toString().trim();if(t)save(t)}).on('error',()=>{});approved(save)
}else if(!login&&!rpc)process.exit(1)
else if(!inner){
 const kid=cp.spawn(process.execPath,[process.argv[1],...args,'--inner'],{stdio:'inherit'})
 if(!on('stubborn'))for(const s of ['SIGTERM','SIGINT','SIGHUP'])process.on(s,()=>kid.kill(s))
 if(login)log({start:true,way:has('--device-auth')?'device':'browser',pid:process.pid,kid:kid.pid})
 kid.on('exit',(c,s)=>{if(s){process.removeAllListeners(s);process.kill(process.pid,s)}else process.exit(c)})
}else{
 const url='https://auth.openai.com/oauth/authorize?client_id=fixture&state=s'+process.pid,emit=x=>console.log(JSON.stringify(x))
 const go=()=>{log({link:true});approved(tag=>{const id='fixture-'+tag,jwt=enc({alg:'none',typ:'JWT'})+'.'+enc({email:'Example '+tag,exp:4102444800,'https://api.openai.com/auth':{chatgpt_account_id:id,workspace_account_id:id,chatgpt_plan_type:'plus',chatgpt_user_id:'u-'+tag}})+'.x'
  fs.writeFileSync(p.join(d,'auth.json'),JSON.stringify({auth_mode:'chatgpt',tokens:{id_token:jwt,access_token:jwt,refresh_token:'invented-'+Date.now(),account_id:id},last_refresh:new Date().toISOString()}));log({wrote:true})
  setTimeout(()=>{log({success:true});if(rpc)emit({method:'account/login/completed',params:{loginId:'fixture',success:true,error:null}});else process.exit(0)},linger())})}
 if(rpc)require('readline').createInterface({input:process.stdin}).on('close',()=>on('stubborn')||process.exit(0)).on('line',l=>{const {id,method}=JSON.parse(l);if(id==null)return
  if(method==='initialize')emit({id,result:{userAgent:'stand-in'}})
  else if(method==='account/login/start'){log({start:true,way:'link',pid:process.ppid,kid:process.pid});emit({id,result:{type:'chatgpt',authUrl:url,loginId:'fixture'}});go()}
  else emit({id,error:{code:-32601,message:'unsupported'}})})
 else{if(has('--device-auth'))console.log('Open this link:\nhttps://auth.openai.com/codex/device?s='+process.pid+'\n\nEnter this one-time code\nABCD-1234\n\n');else console.error('Navigate to this URL to authenticate:\n\n'+url+'\n');go()}
}
