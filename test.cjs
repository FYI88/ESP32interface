const assert=require('node:assert/strict'),fs=require('fs')
const html=fs.readFileSync(__dirname+'/index.html','utf8')
assert.ok(html.includes('isWiFi()?wifiStart()')&&html.includes('isWiFi()?wifiStop()'))
for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/gi))new Function(m[1])
const code=html.slice(html.indexOf('let diagCapable='),html.indexOf('let starting=false',html.indexOf('let diagCapable=')))
const stub={style:{},append(){},replaceChildren(){},querySelector(){return stub}}
const run=new Function('document','localStorage','isWiFi','setInterval','log',code+';return {observeMotor,rows}')
const test=run({body:stub,createElement:()=>stub},{getItem(){},setItem(){}},()=>true,()=>{},()=>{})
const msg={boot:32,reset:'brownout',uptime:4500,stops:[{id:1,ms:3150,reason:'timeout',gap:3005,remote:true},{id:2,ms:730,reason:'vib_warning',vib:0.14,remote:true}]}
test.observeMotor(msg);test.observeMotor(msg)
assert.equal(test.rows.length,3)
assert.match(test.rows[0].text,/0.73 s.*0.14 g/)
assert.match(test.rows[1].text,/3.15 s.*3005 ms/)
assert.match(test.rows[2].text,/Chute de tension/)
console.log('PASS: reset, alarm, timeout, duplicate suppression')

// Settings are opt-in even with absent, malformed, or non-boolean stored values.
const settingsCode=html.slice(html.indexOf('  function applySettings('),html.indexOf('  startDemo(',html.indexOf('  function applySettings(')))
const nodes=Object.fromEntries(['rpm','vol','cur','graphs','speed'].map(key=>['show-'+key,{}]))
nodes['settings-reset']={}
const body={dataset:{}}
let layout='graphs', updates=0
const prefs=new Function('$','document','settingsOptions','metricButtons','state','setLayout','updateTelemetry','localStorage','settingsKey',settingsCode+';return {applySettings,saveSettings}')(
  id=>nodes[id],{body},['rpm','vol','cur','graphs','speed'],{},{get layout(){return layout}},mode=>layout=mode,()=>updates++,{setItem(){}},'test')
prefs.applySettings()
assert.equal(layout,'graphs')
assert.deepEqual(Object.values(body.dataset),['false','false','false','true','false'])
prefs.applySettings({rpm:true,vol:'true',cur:1,graphs:true,speed:true})
assert.deepEqual(Object.values(body.dataset),['true','false','false','true','true'])
prefs.saveSettings({graphs:false})
assert.equal(layout,'compact')
assert.ok(updates===3)
assert.match(html,/location\.origin!=='http:\/\/127\.0\.0\.1:8765'/)
assert.ok(html.includes('state.source === \'demo\' ? demoMotor(false)'))
console.log('PASS: minimal defaults, strict settings, reset, local-only auto-connect, demo stop wiring')
