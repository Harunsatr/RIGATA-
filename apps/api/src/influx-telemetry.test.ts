import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MockRegistry } from './registry'
import { withLiveTelemetry } from './influx-telemetry'

test('Influx query and snapshot are restricted to the Registry actor scope',async ()=>{
  const snapshot = new MockRegistry().snapshot('operator')
  const device = snapshot.devices[0].id
  const foreign = 'RGT-a64d812b'
  const time = new Date().toISOString()
  const query: typeof fetch = async (url,options)=>{
    assert.equal(url,'http://127.0.0.1:8086/api/v2/query?org=rigata')
    assert.match(String(options?.body),new RegExp(device))
    assert.ok(!String(options?.body).includes(foreign))
    return new Response(`#datatype,string,long,dateTime:RFC3339,string,double,double
,result,table,_time,device_id,voltage,current
,_result,0,${time},${device},220.5,23.5
,_result,1,${time},${foreign},221,24
,_result,0,${time},${device},,24
`)
  }
  const result = await withLiveTelemetry({RIGATA_INFLUX_READ_TOKEN:'fixture'},query)(snapshot)
  assert.equal(result.telemetrySource,'mqtt')
  assert.deepEqual(Object.keys(result.telemetry),[device])
  assert.deepEqual(result.telemetry[device],[{at:time,voltage:220.5,current:23.5,location:{up3:'smg',ulp:'smt',gardu:'g1'}}])
  assert.equal(result.devices[0].lastSeen,time)
})

test('Influx outage retains simulated fallback and does not block Registry',async ()=>{
  const snapshot = new MockRegistry().snapshot('viewer')
  const offline: typeof fetch = async ()=>new Response('',{status:503})
  const result = await withLiveTelemetry({RIGATA_INFLUX_READ_TOKEN:'fixture'},offline)(snapshot)
  assert.equal(result.telemetrySource,'fallback')
  assert.ok(Object.values(result.telemetry).flat().some(point=>point.location))
  assert.deepEqual((await withLiveTelemetry({})(snapshot)).devices,snapshot.devices)
})
