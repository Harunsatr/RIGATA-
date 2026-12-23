import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { Command } from '@rigata/shared'
import { MockRegistry } from './registry'

const status = (expected: number) => (error: unknown) =>
  typeof error === 'object' && error !== null && 'getStatus' in error &&
  typeof error.getStatus === 'function' && error.getStatus() === expected

test('move validates permissions and versions and commits exactly once', () => {
  const registry = new MockRegistry()
  const { devices,generation } = registry.snapshot('operator')
  const device = devices[0]
  const mutation = { key:randomUUID(),generation,command:{ type:'move',deviceId:device.id,gardu:'g2',note:'Uji',version:device.version } as const }
  assert.throws(()=>registry.mutate('viewer',mutation),status(403))
  assert.throws(()=>registry.mutate('operator',{ ...mutation,command:{ ...mutation.command,gardu:'g4' } }),status(403))
  assert.throws(()=>registry.mutate('operator',{ ...mutation,generation:randomUUID() }),status(409))
  registry.mutate('operator',mutation)
  registry.mutate('operator',mutation)
  const snapshot = registry.snapshot('operator')
  const active = snapshot.placements.filter(row=>row.deviceId===device.id&&!row.end)
  assert.equal(active.length,1)
  assert.equal(active[0].gardu,'g2')
  assert.ok(snapshot.placements.find(row=>row.deviceId===device.id&&row.gardu==='g1')?.end)
  assert.equal(snapshot.audit.length,1)
  assert.equal(snapshot.devices.find(row=>row.id===device.id)?.version,device.version+1)
  assert.throws(()=>registry.mutate('operator',{ ...mutation,key:randomUUID(),command:{...mutation.command,gardu:'g3'} }),status(409))
  assert.throws(()=>registry.mutate('operator',{ ...mutation,command:{...mutation.command,gardu:'g3'} }),status(409))
  assert.equal(registry.snapshot('operator').placements.find(row=>row.deviceId===device.id&&!row.end)?.gardu,'g2')
})

test('scopes devices, telemetry, placement history, and writes by UP3', () => {
  const registry = new MockRegistry()
  const admin = registry.snapshot('admin')
  const viewer = registry.snapshot('viewer')
  const foreign = admin.devices.find(row=>row.owner==='slt')!
  assert.ok(viewer.devices.every(row=>row.owner==='slt'))
  assert.ok(viewer.placements.every(row=>viewer.devices.some(device=>device.id===row.deviceId)))
  assert.ok(Object.keys(viewer.telemetry).every(id=>viewer.devices.some(device=>device.id===id)))
  assert.equal(viewer.users.length,0)
  const command: Command = { type:'edit',deviceId:foreign.id,version:foreign.version,ct:1,name:'A',status:'aktif' }
  assert.throws(()=>registry.mutate('operator',{ key:randomUUID(),generation:admin.generation,command }),status(404))
})

test('provisioning exposes the token once and retains distinct ownership across a move', () => {
  const registry = new MockRegistry()
  const { id,token } = registry.provision('operator',{ name:'Meter Uji',gardu:'g1',ct:200 })
  assert.match(id,/^RGT-[a-f0-9]{16}$/)
  assert.ok(token.length >= 40)
  const before = registry.snapshot('admin')
  assert.ok(!JSON.stringify(before).includes(token))
  const device = before.devices.find(row=>row.id===id)!
  registry.mutate('admin',{ key:randomUUID(),generation:before.generation,command:{type:'move',deviceId:id,gardu:'g4',note:'Uji',version:device.version} })
  const after = registry.snapshot('admin')
  assert.equal(after.devices.find(row=>row.id===id)?.owner,'smg')
  assert.equal(after.placements.find(row=>row.deviceId===id&&!row.end)?.gardu,'g4')
  assert.ok(!registry.snapshot('viewer').devices.some(row=>row.id===id))
})
