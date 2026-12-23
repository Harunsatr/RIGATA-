import Dexie, { type Table } from 'dexie'
import type { Command, Mutation, Snapshot } from '@rigata/shared'
import { bytes, OFFLINE_BYTES, retainedUntil, validOffline } from './retention'
import type { ModuleEntry } from './revamp'

export interface Entry extends Mutation {
  profile: string
  created: number
  attempts: number
  next: number
  status: 'pending' | 'failed' | 'conflict'
  message?: string
}
class RigataDB extends Dexie {
  snapshots!: Table<{ profile: string; value: Snapshot },string>
  queue!: Table<Entry,string>
  moduleQueue!: Table<ModuleEntry,string>
  moduleVersions!: Table<{ id:string;version:number },string>
  constructor() {
    super('rigata')
    this.version(1).stores({ snapshots:'profile',queue:'key, profile' })
    this.version(2).stores({ moduleQueue:'key, profile', moduleVersions:'id' })
  }
}
export const db = new RigataDB()
export const target = (command: Command) => 'deviceId' in command ? command.deviceId : command.item.id
export const entries = (profile: string) => db.queue.where('profile').equals(profile).sortBy('created')

export async function offlineUsage() {
  const snapshots = await db.snapshots.toArray()
  const queued = await db.queue.toArray()
  return { used:[...snapshots,...queued].reduce((sum,row)=>sum+bytes(row),0),
    pendingBytes:queued.reduce((sum,row)=>sum+bytes(row),0),limit:OFFLINE_BYTES }
}

export async function pruneSnapshots(now = Date.now()) {
  await db.transaction('rw',db.snapshots,async ()=>{
    const snapshots = await db.snapshots.toArray()
    await db.snapshots.bulkDelete(snapshots.filter(row=>!(retainedUntil(row.value)>now)).map(row=>row.profile))
  })
}

export async function saveOffline(value: Snapshot, confirmedKey?: string) {
  const profile = value.user.id
  const cacheable = await validOffline(value,profile)
  await db.transaction('rw',db.snapshots,db.queue,async ()=>{
    if (confirmedKey) await db.queue.delete(confirmedKey)
    await pruneSnapshots()
    if (!cacheable) return
    const record = {profile,value}
    const previous = await db.snapshots.get(profile)
    const stats = await offlineUsage()
    if (stats.used+bytes(record)-(previous ? bytes(previous) : 0)<=OFFLINE_BYTES) {
      await db.snapshots.put(record)
    }
  })
}

export async function enqueueOffline(entry: Entry) {
  await db.transaction('rw',db.snapshots,db.queue,async ()=>{
    await pruneSnapshots()
    if ((await entries(entry.profile)).some(row=>target(row.command)===target(entry.command))) {
      throw new Error('Selesaikan perubahan tertunda untuk data ini terlebih dahulu.')
    }
    const stats = await offlineUsage()
    if (stats.used+bytes(entry)>stats.limit) {
      throw new Error('Penyimpanan offline penuh. Sinkronkan antrean yang ada sebelum menambah perubahan.')
    }
    await db.queue.add(entry)
  })
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export async function api<T>(path: string, profile?: string, body?: unknown): Promise<T> {
  const response = await fetch('/api/'+path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? {'Content-Type':'application/json'} : {}), ...(profile ? {'X-Rigata-Profile':profile} : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(7000),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(response.status, typeof data?.message === 'string' ? data.message : 'API RIGATA tidak dapat dijangkau.')
  return data as T
}
export function overlay(snapshot: Snapshot, queue: Entry[]): Snapshot {
  const copy = structuredClone(snapshot)
  for (const entry of queue) {
    if (entry.status !== 'pending') continue
    const command = entry.command
    if (command.type === 'edit') {
      const device = copy.devices.find(device => device.id === command.deviceId)
      if (device) Object.assign(device,{ name:command.name,ct:command.ct,status:command.status })
    } else if (command.type === 'move' || command.type === 'withdraw') {
      const date = new Date(entry.created).toISOString()
      const current = copy.placements.find(row => row.deviceId === command.deviceId && row.end === null)
      if (current) current.end = date
      const device = copy.devices.find(item => item.id === command.deviceId)
      if (command.type === 'withdraw') {
        if (current) current.endNote = command.note
        if (device) Object.assign(device,{ status:'nonaktif',placementState:'warehouse' })
        continue
      }
      copy.placements.unshift({ id:entry.key,deviceId:command.deviceId,gardu:command.gardu,start:date,end:null,note:command.note })
      if (device) device.placementState = 'installed'
      if (command.transfer) {
        const gardu = copy.locations.find(item => item.id === command.gardu)
        const ulp = copy.locations.find(item => item.id === gardu?.parent)
        if (device && ulp?.parent) device.owner = ulp.parent
      }
    } else if (command.type === 'location') {
      copy.locations = [...copy.locations.filter(row => row.id !== command.item.id),command.item]
    } else {
      copy.users = [...copy.users.filter(row => row.id !== command.item.id),command.item]
    }
  }
  return copy
}
