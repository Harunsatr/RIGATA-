const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const { devicePassword, policy, server } = require('./mqtt-auth.cjs')

const env = {
  RIGATA_DEVICE_SECRET:'fixture-secret',
  RIGATA_TELEGRAF_PASSWORD:'fixture-telegraf',
  RIGATA_CONSUMER_PASSWORD:'fixture-consumer',
}
const active = 'RGT-TEST-A'
const inactive = 'RGT-TEST-B'
const now = 1000
const projection = { expiresAt:now+15000,devices:{[active]:'aktif',[inactive]:'nonaktif'} }

test('auth service allows active publisher on its own topic and denies other statuses and topics',async ()=>{
  const check = policy(env,()=>projection,()=>now)
  for (const [id,allowed] of [[active,true],[inactive,false],['RGT-UNKNOWN',false]]) {
    assert.equal(await check('/authenticate',{username:id,password:devicePassword(env.RIGATA_DEVICE_SECRET,id)}),allowed)
    assert.equal(await check('/authorize',{username:id,topic:'rigata/data/'+id,action:'publish'}),allowed)
  }
  assert.equal(await check('/authenticate',{username:active,password:'wrong'}),false)
  assert.equal(await check('/authorize',{username:active,topic:'rigata/data/'+inactive,action:'publish'}),false)
  assert.equal(await check('/authorize',{username:active,topic:'rigata/data/+',action:'subscribe'}),false)
})

test('consumers only subscribe and missing or expired Registry projection denies device publish',async ()=>{
  const check = policy(env,()=>({...projection,expiresAt:now}),()=>now)
  for (const [username,password] of [['rigata-telegraf',env.RIGATA_TELEGRAF_PASSWORD],['rigata-consumer',env.RIGATA_CONSUMER_PASSWORD]]) {
    assert.equal(await check('/authenticate',{username,password}),true)
    assert.equal(await check('/authorize',{username,topic:'rigata/data/+',action:'subscribe'}),true)
    assert.equal(await check('/authorize',{username,topic:'#',action:'subscribe'}),false)
    assert.equal(await check('/authorize',{username,topic:'rigata/data/'+active,action:'publish'}),false)
  }
  assert.equal(await check('/authorize',{username:active,topic:'rigata/data/'+active,action:'publish'}),false)

  const service = server(policy(env,()=>{throw new Error('projection unavailable')})).listen(0,'127.0.0.1')
  await once(service,'listening')
  try {
    const response = await fetch('http://127.0.0.1:'+service.address().port+'/authenticate',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        username:active,password:devicePassword(env.RIGATA_DEVICE_SECRET,active),
      }),
    })
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),{result:'deny'})
  } finally {
    await new Promise(resolve=>service.close(resolve))
  }
})
