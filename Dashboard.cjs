const fs=require('fs'),crypto=require('crypto')
const ip=process.argv[2]
if(!require('node:net').isIPv4(ip||''))throw Error('Usage: node Dashboard.cjs <ESP32 IPv4 address>')
const keyPath=__dirname+'/GuardianWiFi/Pairing.h'
if(!fs.existsSync(keyPath))throw Error('Run node init.cjs and upload the paired firmware first.')
const key=fs.readFileSync(keyPath,'utf8').match(/"([a-f0-9]{64})"/)?.[1]
if(!key)throw Error('Invalid Pairing.h')
const base='http://'+ip
function mac(text){return crypto.createHmac('sha256',key).update(text).digest('hex')}
async function send(cmd){
 const opts={headers:{Connection:'close'},signal:AbortSignal.timeout(1450),redirect:'error'}
 const nonce=await (await fetch(base+'/nonce',opts)).text()
 if(!/^[0-9a-f]{32}$/.test(nonce))throw Error('device unavailable')
 const text=await (await fetch(base+'/motor',{...opts,method:'POST',body:cmd+mac(nonce+cmd)})).text()
 const flags=text.slice(0,4)
 if(!/^[01]{4}$/.test(flags)||text.slice(4)!==mac(nonce+cmd+flags))throw Error('device signature')
 const [accepted,running,remote,ready]=[...flags].map(x=>x==='1')
 return {accepted,running,remote,ready}
}
let tail=Promise.resolve(),owner='',generation=0
async function control(req,res){
 const id=req.headers['x-guardian']
 const cmd=req.url.split('/').pop()
 if(req.method!=='POST'||req.headers.origin!=='http://127.0.0.1:8765'||!/^[-a-f0-9]{36}$/.test(id||'')||!['P','S','H','X','B','L','F'].includes(cmd)){
 res.writeHead(403);return res.end()}
 const at=Date.now()
 const stopping=['X','B','L','F'].includes(cmd)
 if(stopping){generation++;owner=''}
 const epoch=generation
 tail=tail.then(async()=>{
  if(!stopping&&(Date.now()-at>700||epoch!==generation||res.destroyed))throw Error('expired')
  if(cmd==='H'&&owner!==id)throw Error('inactive')
  const data=await send(cmd)
  if(cmd==='S'&&data.accepted&&generation===epoch)owner=id
  res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify(data))
 }).catch(err=>{console.error(err.message);res.writeHead(503);res.end()})
}

const wifi=fs.readFileSync(__dirname+'/index.html','utf8').replaceAll('__ESP32_IP__',ip)
let state='waiting'
require('http').createServer((req,res)=>{
res.setHeader('Cache-Control','no-store')
res.setHeader('X-Frame-Options','DENY')
if(req.headers.host!=='127.0.0.1:8765'){res.writeHead(403);return res.end()}
if(req.url.startsWith('/motor/'))return control(req,res)
if(req.url==='/state'){
if(req.method==='POST'&&req.headers.origin==='http://127.0.0.1:8765')req.once('data',b=>state=b.toString().slice(0,150))
res.setHeader('Content-Type','text/plain; charset=utf-8');return res.end(state)}
if(!['/','/index.html','/wifi'].includes(req.url)){res.writeHead(404);return res.end()}
res.setHeader('Content-Type','text/html; charset=utf-8')
res.end(wifi)
}).listen(8765,'127.0.0.1',()=>console.log('Dashboard: http://127.0.0.1:8765/wifi'))


