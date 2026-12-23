import assert from 'node:assert/strict'
import { test } from 'node:test'
import { historicalTelemetry } from './historical-telemetry'
import { MockRegistry } from './registry'
import type { Reading } from '@rigata/shared'

test('historical locations use half-open UTC intervals across gardu, ULP and UP3',()=>{
  const snapshot = new MockRegistry().snapshot('admin')
  const id = snapshot.devices[0].id
  const original = snapshot.placements.find(row=>row.deviceId===id && row.end===null)!
  const before = '2026-12-10T03:00:00.000Z'
  const crossUlp = '2026-12-10T04:00:00.000Z'
  const transfer = '2026-12-10T05:00:00.000Z'
  snapshot.placements = [
    {...original,start:before,end:crossUlp,gardu:'g1'},
    {...original,start:crossUlp,end:transfer,gardu:'g3'},
    {...original,start:transfer,end:null,gardu:'g4'},
  ]
  const points: Reading[] = ['2026-12-10T02:59:59.999Z',before,'2026-12-10T11:00:00+07:00',
    '2026-12-10T04:59:59.999Z','2026-12-10T12:00:00+07:00'].map(at=>({at,voltage:220,current:10}))
  const resolved = historicalTelemetry(snapshot,{[id]:points})[id]
  assert.deepEqual(resolved.map(row=>row.location?.gardu ?? null),[null,'g1','g3','g3','g4'])
  assert.deepEqual(resolved.map(row=>row.location?.up3 ?? null),[null,'smg','smg','smg','slt'])
  assert.deepEqual(resolved.map(row=>row.location?.ulp ?? null),[null,'smt','bny','bny','slt-k'])

  // After an ownership transfer, only the current owner gets a candidate device.
  // The new owner sees only points backed by placements in its allowed physical scope.
  const viewer = new MockRegistry().snapshot('viewer')
  const scoped = {...viewer,devices:[{...snapshot.devices[0],owner:'slt'}],placements:[snapshot.placements[2]]}
  assert.deepEqual(historicalTelemetry(scoped,{[id]:points})[id].map(row=>row.location?.gardu),['g4'])
  assert.deepEqual(Object.keys(historicalTelemetry({...scoped,devices:[]},{[id]:points})),[])
})
