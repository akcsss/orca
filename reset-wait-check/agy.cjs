// Stand-in for Antigravity, NOT the real program: speaks its chat protocol, invented login, asks only the local mock.
const fs=require('fs'),p=require('path'),http=require('http'),{randomUUID}=require('crypto'),a=process.argv.slice(2),h=process.env.QA_AGY_ROOT,port=+fs.readFileSync(h+'/mport','utf8')
const log=x=>fs.appendFileSync(h+'/agy.log',JSON.stringify({at:Date.now(),pid:process.pid,...x})+'\n')
const ask=(method,body)=>new Promise((r,j)=>{const q=http.request({host:'127.0.0.1',port,path:'/agy',method,agent:false,headers:{'content-type':'application/json'}},s=>{let d='';s.on('data',x=>d+=x).on('end',()=>{try{r(JSON.parse(d))}catch(e){j(e)}})});q.on('error',j);q.end(body?JSON.stringify(body):undefined)})
if(a.includes('--version')||a.includes('-v')){console.log('1.6.2');process.exit()}
const iso=s=>new Date(s*1000).toISOString()
if(a.includes('usage')||a.includes('/usage')){ask('GET').then(z=>{console.log(JSON.stringify({status:'SUCCESS',command:{name:'usage',data:{groups:[{name:'Gemini',buckets:[{id:'gemini-5h',name:'5-hour',window:'5h',remaining_fraction:1-z.session.pct/100,reset_time:iso(z.session.at)},{id:'gemini-weekly',name:'Weekly',window:'weekly',remaining_fraction:1-z.weekly.pct/100,reset_time:iso(z.weekly.at)}]}]}}}));process.exit()})}
else if(!a.includes('acp')){log({refused:a});process.exit(1)}
else{
 const S=new Map(),send=o=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\n'),M=[{modelId:'gemini-3-pro-m',name:'Gemini 3 Pro M'}],mode=v=>({id:'mode',name:'Mode',category:'mode',type:'select',currentValue:v,options:[...new Set(['default','plan','auto','accept-edits',v])].map(x=>({value:x,name:x}))}),face=v=>({configOptions:[mode(v)],models:{availableModels:M,currentModelId:M[0].modelId}})
 require('readline').createInterface({input:process.stdin}).on('close',()=>process.exit(0)).on('line',async l=>{let m;try{m=JSON.parse(l)}catch{return}if(m.id===undefined||!m.method)return
  const q=m.params??{},ok=result=>send({id:m.id,result}),sid=q.sessionId;log({method:m.method,sid})
  if(m.method==='initialize')return ok({protocolVersion:1,agentCapabilities:{loadSession:true,promptCapabilities:{},sessionCapabilities:{resume:{},close:{},load:{},list:{},fork:{}},mcpCapabilities:{http:true},_meta:{antigravity:{systemPrompt:{append:true}}}},agentInfo:{name:'Antigravity ACP Server',version:'1.6.2'},authMethods:[]})
  if(m.method==='session/list')return ok({sessions:[...S].map(([sessionId,s])=>({sessionId,cwd:s.cwd}))})
  if(m.method==='session/new'){const id=randomUUID();S.set(id,{cwd:q.cwd,mode:'default'});return ok({sessionId:id,...face('default')})}
  if(m.method==='session/load'||m.method==='session/resume'){S.set(sid,{cwd:q.cwd,mode:'default'});return ok(face('default'))}
  if(m.method==='session/set_config_option'){const s=S.get(sid);if(s&&q.configId==='mode')s.mode=q.value;return ok({configOptions:[mode(s?.mode??'default')]})}
  if(m.method==='session/prompt'){const text=(q.prompt??[]).filter(b=>b?.type==='text').map(b=>b.text).join('\n'),up=update=>send({method:'session/update',params:{sessionId:sid,update}})
   const r=await ask('POST',{sid,text});up({sessionUpdate:'user_message_chunk',content:{type:'text',text}})
   up({sessionUpdate:'agent_message_chunk',content:{type:'text',text:r.wait?`\n\u26a0 Individual quota reached. Please upgrade your subscription to increase your limits. Resets in ${r.wait}s.\n`:r.text}})
   return ok({stopReason:'end_turn',...(r.wait?{}:{usage:{inputTokens:20,outputTokens:12,cachedReadTokens:0,cachedWriteTokens:0,thoughtTokens:0,totalTokens:32}})})}
  ok({})})}
