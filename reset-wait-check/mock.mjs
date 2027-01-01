// mock.mjs <port> <folder>: the only "outside" there is. Model and usage answers for Codex and Claude, told by <folder>/ctl.json; every request goes to <folder>/requests.
// Plain HTTP for the programs, and CONNECT for the two usage hosts Orca asks itself. Anything else is refused and written down.
import http from 'node:http';import tls from 'node:tls';import fs from 'node:fs';import zlib from 'node:zlib'
const [port,h]=[+process.argv[2],process.argv[3]],J=JSON.stringify
const log=x=>fs.appendFileSync(h+'/requests',J({at:Date.now(),...x})+'\n'),ctl=()=>JSON.parse(fs.readFileSync(h+'/ctl.json','utf8'))
const wire=ev=>ev.map(([e,d])=>`event: ${e}\ndata: ${J(d)}\n\n`).join(''),open200=(res,head={})=>res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache',...head})
const sse=(res,ev,head)=>{if(!res.headersSent)open200(res,head);res.end(wire(ev.slice(res.begun??0)))}
// An agent at work has already said something: the first words go out at once, the rest when the driver lets go.
const FIRST='Looking at the ferns. ',begin=(res,ev,n)=>{open200(res);res.write(wire(ev));res.begun=n}
const texts=c=>typeof c==='string'?[c]:Array.isArray(c)?c.filter(b=>typeof b?.text==='string').map(b=>b.text):[]
const wrap=t=>/^\s*<(environment_context|permissions|user_instructions|system-reminder|collaboration_mode|skills|plugins|apps)/.test(t)||t.startsWith('# AGENTS.md')
const last=l=>{for(let i=l.length-1;i>=0;i--){if(l[i]?.role!=='user')continue;const t=texts(l[i].content).filter(x=>x.trim()&&!wrap(x));if(t.length)return t.at(-1).trim()}return ''}
const marks=t=>[...new Set(t.match(/\bQA[A-Z]+[0-9A-Z]*\b/g)??[])]
const who=q=>{const a=String(q.headers.authorization??'')+' '+String(q.headers['chatgpt-account-id']??'')+' '+String(q.headers['x-qa-home']??'');let j='';try{j=Buffer.from(a.split('.')[1]??'','base64url').toString()}catch{};const s=a+j;return /invented-saved-one|fixture-one/.test(s)?'one':/invented-saved-two|fixture-two/.test(s)?'two':/system|\.codex/.test(s)?'system':'?'}
const iso=s=>new Date(s*1000).toISOString(),n=()=>Math.floor(Date.now()/1000);let seq=0
// The job a request belongs to: the newest QAJOB<letter> any person-side text in it names. "fresh": the job itself is what was just sent.
const plain=l=>l.filter(x=>x?.role==='user').map(x=>texts(x.content).join('\n')).filter(t=>t.trim()&&!/^\s*(<environment_context|# AGENTS.md|<permissions)/.test(t))
const jobOf=l=>{const ts=plain(l);for(let i=ts.length-1;i>=0;i--){const a=[...ts[i].matchAll(/QAJOB([A-Z])|QA(T)YPED/g)].at(-1);if(a){const ev=[...ts[i].matchAll(/QAEVT(\d)/g)].at(-1)?.[1]??'';return {letter:a[1]??a[2],ev,fresh:i===ts.length-1}}}return null}
// What is closed right now, and until when. "roll": every refusal names a new reset a few seconds ahead. "only": just this account.
const hits={},now=()=>Date.now()/1000
const shut=(p,acc)=>{const w=ctl()[p];if(!w||now()<w.from||(w.only&&acc!==w.only))return null;if(w.windows){const x=w.windows.find(([a,b])=>now()>=a&&now()<b);return x?x[1]:null}return w.roll?Math.ceil(now()+w.roll):now()<w.at?w.at:null}
const refuse=(p,acc)=>{const w=ctl()[p];if(w?.fail&&now()>=w.from)return {fail:w.fail};if(w?.failAt&&now()>=w.failAt)return {fail:400};const at=shut(p,acc);if(at)hits[p+acc]=at;return at?{at}:null}
const usageOf=(p,acc)=>{const hit=hits[p+acc]??0,far=ctl().far;return {session:hit>now()?{pct:100,at:hit}:{pct:2,at:Math.floor(now())+18000},weekly:{pct:20,at:far}}}
const said=j=>j?(j.fresh||j.letter)&&`The ferns are watered and look fine. QAANSWER${j.letter}${j.ev}`:'Done.'
const agy={}
function answer(q,res,body){
 const u=(q.url??'/').split('?')[0],c=ctl(),acc=who(q)
 if(q.method==='GET'&&/\/usage$/.test(u)){const p=u.includes('/oauth/')?'claude':'codex',z=usageOf(p,acc)
  log({usage:p,acc,grants:/cedar/.test(q.url)||undefined,told:z})
    const w=(x,sec)=>x==null?null:{used_percent:x.pct,limit_window_seconds:sec,reset_at:x.at,reset_after_seconds:Math.max(1,x.at-n())},k=x=>x==null?null:{utilization:x.pct,resets_at:iso(x.at)}
  res.writeHead(200,{'content-type':'application/json'})
  if(p==='claude')return res.end(J({five_hour:k(z.session),seven_day:k(z.weekly)}))
  // A plan with only a weekly limit reports it in the first place, as Codex does.
  const [a,b]=z.session?[w(z.session,18000),w(z.weekly,604800)]:[w(z.weekly,604800),null]
  return res.end(J({plan_type:'plus',rate_limit:{allowed:true,limit_reached:false,primary_window:a,secondary_window:b}}))}
 if(q.method==='POST'&&/count_tokens$/.test(u)){res.writeHead(200,{'content-type':'application/json'});return res.end('{"input_tokens":12}')}
 if(q.method==='POST'&&/\/v1\/messages$/.test(u)){const p=JSON.parse(body),jb=jobOf(p.messages??[]),t=last(p.messages??[]),aux=!(p.tools?.length>2)||t==='Hi'||t.startsWith('[SUGGESTION MODE')||t.includes('NO_PREDICTION'),m={},id='msg_'+ ++seq
  const go=()=>{const no=aux?null:refuse('claude',acc),m={at:no?.at},lim=no?.at?'session':undefined
   log({model:'claude',acc,aux:aux?(/SUGGESTION MODE|NO_PREDICTION/.test(t)?'next-message guess':true):undefined,status:no?.fail??(lim?429:200),job:aux?undefined:jb?.letter,ev:jb?.ev||undefined,fresh:(!aux&&jb?.fresh)||undefined,nobodyListening:res.destroyed||undefined,kind:lim||undefined,marks:marks(t),cont:/(^|\n)Continue where you left off/.test(t)||undefined,last:aux?undefined:t.slice(-160),tools:aux?undefined:p.tools?.length})
   if(no?.fail){res.writeHead(no.fail,{'content-type':'application/json'});return res.end(J({type:'error',error:{type:'invalid_request_error',message:'The mock does not take this request.'}}))}
   if(lim){const at=String(m.at),x={'anthropic-ratelimit-unified-status':'rejected','anthropic-ratelimit-unified-reset':at,'x-should-retry':'false','anthropic-ratelimit-unified-overage-status':'rejected','anthropic-ratelimit-unified-overage-disabled-reason':'org_level_disabled'}
    if(lim==='session')Object.assign(x,{'anthropic-ratelimit-unified-representative-claim':'five_hour','anthropic-ratelimit-unified-5h-status':'rejected','anthropic-ratelimit-unified-5h-reset':at,'anthropic-ratelimit-unified-5h-utilization':'1.0'})
    if(lim==='weekly')Object.assign(x,{'anthropic-ratelimit-unified-representative-claim':'seven_day','anthropic-ratelimit-unified-7d-status':'rejected','anthropic-ratelimit-unified-7d-reset':at,'anthropic-ratelimit-unified-7d-utilization':'1.0'})
    res.writeHead(429,{'content-type':'application/json',...x});return res.end(J({type:'error',error:{type:'rate_limit_error',message:"This request would exceed your account's rate limit."}}))}
   const text=aux?'Garden notes':jb?said(jb):'Done.'
   if(p.stream===false||!p.stream){res.writeHead(200,{'content-type':'application/json'});return res.end(J({id,type:'message',role:'assistant',model:p.model,content:[{type:'text',text}],stop_reason:'end_turn',stop_sequence:null,usage:{input_tokens:12,output_tokens:4}}))}
   sse(res,[['message_start',{type:'message_start',message:{id,type:'message',role:'assistant',model:p.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:12,output_tokens:1}}}],['content_block_start',{type:'content_block_start',index:0,content_block:{type:'text',text:''}}],['content_block_delta',{type:'content_block_delta',index:0,delta:{type:'text_delta',text}}],['content_block_stop',{type:'content_block_stop',index:0}],['message_delta',{type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:4}}],['message_stop',{type:'message_stop'}]])}
  if(!aux&&m.hold&&m.stream){const u={input_tokens:12,output_tokens:1};begin(res,[['message_start',{type:'message_start',message:{id,type:'message',role:'assistant',model:p.model,content:[],stop_reason:null,stop_sequence:null,usage:u}}],['content_block_start',{type:'content_block_start',index:0,content_block:{type:'text',text:''}}],['content_block_delta',{type:'content_block_delta',index:0,delta:{type:'text_delta',text:FIRST}}]],2)}return void setTimeout(go,!aux&&jb?.fresh?(ctl().claude?.slow??0)*1000:0)}
 if(q.method==='POST'&&/\/responses$/.test(u)){const p=JSON.parse(body),jb=jobOf(Array.isArray(p.input)?p.input:[]),t=last(Array.isArray(p.input)?p.input:[{role:'user',content:p.input}]),aux=!(p.tools?.length>1)||t==='Hi'||t.startsWith('[SUGGESTION MODE')||t.includes('NO_PREDICTION'),m={},id='resp_'+ ++seq,mid='m_'+id
  const go=()=>{const no=aux?null:refuse('codex',acc),m={at:no?.at},lim=no?.at?'session':undefined
   log({model:'codex',acc,aux:aux?(/SUGGESTION MODE|NO_PREDICTION/.test(t)?'next-message guess':true):undefined,status:no?.fail??(lim?429:200),job:aux?undefined:jb?.letter,ev:jb?.ev||undefined,fresh:(!aux&&jb?.fresh)||undefined,nobodyListening:res.destroyed||undefined,kind:lim||undefined,marks:marks(t),cont:/(^|\n)Continue where you left off/.test(t)||undefined,last:aux?undefined:t.slice(-160),tools:aux?undefined:p.tools?.length})
   if(no?.fail){res.writeHead(no.fail,{'content-type':'application/json'});return res.end(J({type:'error',error:{type:'invalid_request_error',message:'The mock does not take this request.'}}))}
   if(lim){const x={},pre=(k,min)=>Object.assign(x,{[`x-${k}-primary-used-percent`]:'100',[`x-${k}-primary-window-minutes`]:String(min),[`x-${k}-primary-reset-at`]:String(m.at)})
    if(lim==='session')pre('codex',300);if(lim==='weekly'||lim==='model-weekly')pre('codex',10080)
    if(lim.startsWith('model')){pre('codex-spark',10080);x['x-codex-spark-limit-name']='GPT-5.3-Codex-Spark';x['x-codex-active-limit']='codex_spark'}
    res.writeHead(429,{'content-type':'application/json',...x});return res.end(J({error:{type:'usage_limit_reached',message:'The usage limit has been reached',plan_type:'plus',resets_at:m.at,resets_in_seconds:Math.max(1,m.at-n())}}))}
   const text=aux?'Garden notes':jb?said(jb):'Done.',item={id:mid,type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:(res.begun?FIRST:'')+text}]}
   sse(res,[['response.created',{type:'response.created',response:{id,status:'in_progress'}}],['response.output_item.added',{type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress',content:[]}}],['response.output_text.delta',{type:'response.output_text.delta',item_id:mid,output_index:0,content_index:0,delta:text}],['response.output_item.done',{type:'response.output_item.done',output_index:0,item}],['response.completed',{type:'response.completed',response:{id,status:'completed',output:[item],usage:{input_tokens:12,input_tokens_details:{cached_tokens:0},output_tokens:4,output_tokens_details:{reasoning_tokens:0},total_tokens:16}}}]],m.week?{'x-codex-primary-used-percent':'100','x-codex-primary-window-minutes':'10080','x-codex-primary-reset-at':String(m.week)}:{})}
  if(!aux&&m.hold&&m.stream){begin(res,[['response.created',{type:'response.created',response:{id,status:'in_progress'}}],['response.output_item.added',{type:'response.output_item.added',output_index:0,item:{id:mid,type:'message',role:'assistant',status:'in_progress',content:[]}}],['response.output_text.delta',{type:'response.output_text.delta',item_id:mid,output_index:0,content_index:0,delta:FIRST}]],2)}return void setTimeout(go,!aux&&jb?.fresh?(ctl().codex?.slow??0)*1000:0)}
 if(q.method==='POST'&&u==='/agy'){const p=JSON.parse(body),jb0=jobOf([{role:'user',content:p.text}]);if(jb0)agy[p.sid]=jb0;const jb=jb0??(agy[p.sid]&&{...agy[p.sid],fresh:false}),no=refuse('antigravity','system')
  log({model:'antigravity',acc:'stand-in',status:no?429:200,job:jb?.letter,fresh:jb?.fresh||undefined,marks:marks(p.text),cont:/(^|\n)Continue where you left off/.test(p.text)||undefined,last:p.text.slice(-160)})
  res.writeHead(200,{'content-type':'application/json'});return res.end(J(no?{wait:Math.max(2,Math.round(no.at-now()))}:{text:said(jb)}))}
 if(q.method==='GET'&&u==='/agy'){const z=usageOf('antigravity','system');log({usage:'antigravity',acc:'stand-in',told:z});res.writeHead(200,{'content-type':'application/json'});return res.end(J(z))}
 if(/accounts\/check/.test(u)){const id=q.headers['chatgpt-account-id']||'acct-system',e={account_id:id,id,name:null,structure:'personal',plan_type:'plus',is_deactivated:false,can_access_with_session:true};res.writeHead(200,{'content-type':'application/json'});return res.end(J({accounts:{[id]:{...e,account:e,features:[],entitlement:{}}},account_ordering:[id]}))}
 log({other:q.method+' '+u});res.writeHead(404,{'content-type':'application/json'});res.end('{}')}
// A held answer waits until the driver removes its name: that is how a turn is still running while a person writes more.
const hold=(name,go)=>{const t=setInterval(()=>{if(ctl().release?.includes(name)){clearInterval(t);go()}},60)}
const take=(q,res)=>{const b=[];q.on('data',x=>b.push(x));q.on('end',()=>{let d=Buffer.concat(b);const e=q.headers['content-encoding'];try{if(e==='gzip')d=zlib.gunzipSync(d);if(e==='zstd')d=zlib.zstdDecompressSync(d)}catch{};try{answer(q,res,d.toString())}catch(x){log({broken:x.message,url:q.url});res.writeHead(500);res.end()}})}
const s=http.createServer((q,res)=>/^http/.test(q.url)?(log({refused:q.url.split('?')[0]}),res.writeHead(503),res.end()):take(q,res)),inner=http.createServer(take)
const ctx=tls.createSecureContext({key:fs.readFileSync(h+'/tls.key'),cert:fs.readFileSync(h+'/tls.crt')})
s.on('connect',(q,sock,head)=>{const [host]=q.url.split(':');sock.on('error',()=>{});if(!['chatgpt.com','api.anthropic.com'].includes(host)){log({refused:q.url});return sock.end('HTTP/1.1 503 No\r\nConnection: close\r\n\r\n')}
 sock.write('HTTP/1.1 200 OK\r\n\r\n');if(head?.length)sock.unshift(head);const t=new tls.TLSSocket(sock,{isServer:true,secureContext:ctx});t.on('error',()=>{});inner.emit('connection',t)})
s.listen(port,'127.0.0.1',()=>log({listening:port}))
