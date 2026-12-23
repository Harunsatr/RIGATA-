const assert=require('node:assert/strict')
const { test }=require('node:test')
const { mkdir,mkdtemp,rm,rmdir }=require('node:fs/promises')
const { resolve }=require('node:path')
const { Ledger,line,worker }=require('./telemetry-dedup.cjs')

test('durable outbox keeps retry identity and separates equal values at equal source times',async ()=>{
  await mkdir('.monitoring-local',{recursive:true})
  const path=await mkdtemp(resolve('.monitoring-local','ledger-test-'))
  const file=resolve(path,'events.sqlite')
  const source=Date.now()
  const original={name:'rigata_meter',tags:{device_id:'RGT-TEST'},fields:{
    event_id:'event-001',measured_at_ms:source,voltage:220,current:23.5,
  }}
  let now=source
  let ledger=new Ledger(file,()=>now)
  try {
    assert.deepEqual(ledger.accept([original]),{accepted:1,duplicates:0,rejected:0})
    const before=line(ledger.pending()[0])
    await worker(ledger,{RIGATA_INGEST_KEY:'fixture',RIGATA_INFLUX_WRITE_TOKEN:'fixture'},async()=>new Response('',{status:503})).drain()
    assert.equal(ledger.pending().length,1)
    ledger.close()
    ledger=new Ledger(file,()=>now)
    assert.equal(line(ledger.pending()[0]),before)
    assert.equal(ledger.accept([original]).duplicates,1)
    assert.equal(ledger.accept([{...original,fields:{...original.fields,voltage:225}}]).rejected,1)
    const peer={...original,fields:{...original.fields,event_id:'event-002'}}
    assert.equal(ledger.accept([peer]).accepted,1)
    const batch=ledger.pending()
    const times=batch.map(row=>line(row).split(' ').at(-1))
    assert.equal(new Set(times).size,2)
    assert.ok(times.every(time=>BigInt(time)/1000000n===BigInt(source)))
    let written=''
    await worker(ledger,{RIGATA_INGEST_KEY:'fixture',RIGATA_INFLUX_WRITE_TOKEN:'fixture'},async (_url,request)=>{
      written=String(request.body)
      return new Response(null,{status:204})
    }).drain()
    assert.equal(written.split('\n').length,2)
    assert.equal(ledger.pending().length,0)
    ledger.close()
    ledger=new Ledger(file,()=>now)
    assert.equal(ledger.accept([original]).duplicates,1)
    now+=32*86400000
    ledger.cleanup()
    assert.equal(ledger.accept([original]).rejected,1)
  } finally {
    ledger.close()
    await rm(file,{force:true})
    await rm(file+'-wal',{force:true})
    await rm(file+'-shm',{force:true})
    await rmdir(path)
  }
})
