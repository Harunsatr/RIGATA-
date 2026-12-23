import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common'
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import type { Audit, Command, Device, Location, Mutation, Placement, Snapshot, User } from '@rigata/shared'
import { seed } from './seed'
import { SimulatedTelemetry, type TelemetryAdapter } from './telemetry'

function valid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException(message)
}
function text(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit
}
function version(current: { version: number }, expected: number) {
  if (current.version !== expected) {
    throw new ConflictException({ message: 'Data server sudah berubah. Tinjau data terbaru sebelum mengirim ulang.', current })
  }
}
const statuses = ['baru','aktif','nonaktif','rusak']

export interface RegistryAdapter {
  snapshot(actor: string): Snapshot | Promise<Snapshot>
  detail(actor: string, id: string): Device | Promise<Device>
  mutate(actor: string, body: Mutation): { key: string } | Promise<{ key: string }>
  provision(actor: string, body: Provision): Provisioned | Promise<Provisioned>
}

export type Provision = { name: string; gardu: string; ct: number }
export type Provisioned = { id: string; token: string }
export type RegistryData = ReturnType<typeof seed>
export type RegistryAudit = Audit & { actorId: string }
export type RegistryState = {
  generation: string
  data: RegistryData
  audit: RegistryAudit[]
  tokens: Map<string,string>
  receipts: Map<string,string>
  live: Set<string>
}

export function seedState(generation: string = randomUUID()): RegistryState {
  const now = Date.now()
  const data = seed(now)
  return {
    generation, data, audit: [], tokens: new Map(), receipts: new Map(),
    live: new Set(data.devices.filter(device =>
      device.status === 'aktif' && device.lastSeen && now-Date.parse(device.lastSeen)<120_000
    ).map(device=>device.id)),
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left],[right])=>left.localeCompare(right))
      .map(([key,item])=>[key,canonical(item)]))
  }
  return value
}

export class RegistryModel implements RegistryAdapter {
  constructor(private readonly state: RegistryState, private readonly telemetry: TelemetryAdapter = new SimulatedTelemetry()) {}

  private get data() { return this.state.data }

  user(id: string) {
    const user = this.data.users.find(user => user.id === id && user.active)
    if (!user) throw new UnauthorizedException('Sesi demo tidak aktif.')
    return user
  }

  private allowed(user: User, owner: string) {
    return user.role === 'admin' || user.up3.includes(owner)
  }

  private location(id: string | null) {
    return this.data.locations.find(location => location.id === id)
  }

  private ownerOf(location: Location): string {
    return location.kind === 'up3' ? location.id : this.ownerOf(this.location(location.parent)!)
  }

  private station(user: User, id: string) {
    const gardu = this.location(id)
    valid(gardu?.kind === 'gardu', 'Pilih gardu aktif.')
    const ulp = this.location(gardu.parent)!
    const up3 = this.location(ulp.parent)!
    if (!this.allowed(user, up3.id)) throw new ForbiddenException('Tujuan di luar cakupan UP3 akun.')
    valid(gardu.active && ulp.active && up3.active, 'Gardu, ULP, dan UP3 tujuan harus aktif.')
    return { gardu, owner: up3.id }
  }

  private device(user: User, id: string) {
    const device = this.data.devices.find(device => device.id === id && this.allowed(user, device.owner))
    if (!device) throw new NotFoundException('Perangkat tidak ditemukan.')
    return device
  }

  private placement(deviceId: string, gardu: string, start: string, note: string): Placement {
    return { id: randomUUID(), deviceId, gardu, start, note, end: null }
  }

  private record(user: User, action: string, owner?: string) {
    this.state.audit.unshift({ id: randomUUID(), at: new Date().toISOString(), actor: user.name, actorId:user.id, action, owner })
  }

  private activePlacement(id: string) {
    return this.data.placements.find(row=>row.deviceId===id && row.end===null)
  }

  private canAccessPlacement(user: User, placement: Placement) {
    return this.allowed(user,this.ownerOf(this.location(placement.gardu)!))
  }

  private changeStatus(device: Device, status: Device['status']) {
    if (status === device.status) return
    if (status === 'aktif') {
      device.lastSeen = new Date().toISOString()
      this.state.live.add(device.id)
    } else if (this.state.live.delete(device.id)) {
      device.lastSeen = new Date(Math.max(Date.now()-20_000,device.lastSeen ? Date.parse(device.lastSeen) : 0)).toISOString()
    }
    device.status = status
  }

  private deviceAt(user: User, device: Device, now: number): Device {
    const placement = this.activePlacement(device.id)
    return {
      ...device,
      placementState: placement ? (this.canAccessPlacement(user,placement) ? 'installed' : 'restricted') : 'warehouse',
      lastSeen: this.state.live.has(device.id) && device.status === 'aktif'
        ? new Date(Math.max(now-20_000, device.lastSeen ? Date.parse(device.lastSeen) : 0)).toISOString()
        : device.lastSeen,
    }
  }

  detail(actor: string, id: string): Device {
    const user = this.user(actor)
    return this.deviceAt(user,this.device(user,id),Date.now())
  }

  snapshot(actor: string): Snapshot {
    const user = this.user(actor)
    const now = Date.now()
    const devices = this.data.devices.filter(device => this.allowed(user, device.owner)).map(device => this.deviceAt(user,device,now))
    const ids = new Set(devices.map(device => device.id))
    const locations = this.data.locations.filter(location => this.allowed(user, this.ownerOf(location)))
    const locationIds = new Set(locations.map(location => location.id))
    return structuredClone({
      user, devices, locations,
      placements: this.data.placements.filter(row => ids.has(row.deviceId) && locationIds.has(row.gardu)),
      users: user.role === 'admin' ? this.data.users : [],
      audit: this.state.audit.filter(row => user.role === 'admin' || (row.owner && this.allowed(user,row.owner)))
        .map(({id,at,actor,action,owner})=>({id,at,actor,action,owner})),
      telemetry: Object.fromEntries(devices.filter(device => device.lastSeen).map(device => [
        device.id, this.telemetry.readings(device.id, now).filter(reading => reading.at <= device.lastSeen!),
      ])),
      at: new Date(now).toISOString(), generation:this.state.generation,
    })
  }

  provision(actor: string, body: Provision) {
    const user = this.user(actor)
    if (!['admin','operator'].includes(user.role)) throw new ForbiddenException()
    valid(body && text(body.name,120) && Number.isSafeInteger(body.ct) && body.ct > 0 && body.ct <= 100000, 'Nama dan rasio CT wajib valid.')
    const { gardu, owner } = this.station(user,body.gardu)
    const id = 'RGT-' + randomBytes(8).toString('hex')
    const token = randomBytes(32).toString('base64url')
    const salt = randomBytes(16).toString('hex')
    this.state.tokens.set(id, salt + ':' + scryptSync(token,salt,64).toString('hex'))
    this.data.devices.push({ id, name: body.name.trim(), ct: body.ct, owner, status:'baru', lastSeen:null, version:1 })
    this.data.placements.unshift(this.placement(id,gardu.id,new Date().toISOString(),'Penempatan awal'))
    this.record(user,'Provisioning '+id,owner)
    return { id, token }
  }

  mutate(actor: string, body: Mutation) {
    const user = this.user(actor)
    if (!['admin','operator'].includes(user.role)) throw new ForbiddenException()
    valid(body && typeof body.key === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(body.key) && body.command && typeof body.command === 'object', 'Operasi sinkronisasi tidak valid.')
    if (body.generation !== this.state.generation) throw new ConflictException('Dataset telah berubah. Tinjau data server sebelum membuat perubahan baru.')
    const receipt = actor + ':' + body.key
    const fingerprint = createHash('sha256').update(JSON.stringify(canonical(body.command))).digest('hex')
    if (this.state.receipts.has(receipt)) {
      if (this.state.receipts.get(receipt) !== fingerprint) throw new ConflictException('Kunci sudah dipakai oleh operasi lain.')
      return { key: body.key }
    }
    const command = body.command
    switch (command.type) {
      case 'move': {
        const device = this.device(user,command.deviceId)
        version(device,command.version)
        valid(typeof command.note === 'string' && command.note.length <= 255, 'Catatan maksimum 255 karakter.')
        valid(command.transfer === undefined || typeof command.transfer === 'boolean', 'Pilihan transfer tidak valid.')
        if (command.transfer && user.role !== 'admin') throw new ForbiddenException('Transfer kepemilikan memerlukan admin.')
        const { gardu, owner } = this.station(user,command.gardu)
        const current = this.activePlacement(device.id)
        if (current && !this.canAccessPlacement(user,current)) throw new ForbiddenException('Gardu asal di luar cakupan UP3 akun.')
        valid(current?.gardu !== gardu.id, 'Perangkat sudah berada di gardu tersebut.')
        const now = new Date().toISOString()
        if (current) current.end = now
        this.data.placements.unshift(this.placement(device.id,gardu.id,now,command.note))
        if (command.transfer === true) device.owner = owner
        device.version++
        this.record(user,'Pindah gardu '+device.id,device.owner)
        break
      }
      case 'withdraw': {
        const device = this.device(user,command.deviceId)
        version(device,command.version)
        valid(text(command.note,255), 'Isi alasan pencabutan (maksimum 255 karakter).')
        const current = this.activePlacement(device.id)
        valid(current, 'Perangkat tidak memiliki penempatan aktif.')
        if (!this.canAccessPlacement(user,current)) throw new ForbiddenException('Gardu asal di luar cakupan UP3 akun.')
        current.end = new Date().toISOString()
        current.endNote = command.note.trim()
        this.changeStatus(device,'nonaktif')
        device.version++
        this.record(user,'Cabut ke gudang '+device.id,device.owner)
        break
      }
      case 'edit': {
        const device = this.device(user,command.deviceId)
        version(device,command.version)
        valid(text(command.name,120) && Number.isSafeInteger(command.ct) && command.ct > 0 && command.ct <= 100000 && statuses.includes(command.status), 'Data perangkat tidak valid.')
        this.changeStatus(device,command.status)
        Object.assign(device,{ name:command.name.trim(), ct:command.ct, version:device.version+1 })
        this.record(user,'Ubah perangkat '+device.id,device.owner)
        break
      }
      case 'location':
        if (user.role !== 'admin') throw new ForbiddenException()
        this.saveLocation(user,command.item)
        break
      case 'user':
        if (user.role !== 'admin') throw new ForbiddenException()
        this.saveUser(user,command.item)
        break
      default:
        throw new BadRequestException('Jenis operasi tidak dikenali.')
    }
    this.state.receipts.set(receipt,fingerprint)
    return { key: body.key }
  }

  private saveLocation(user: User, item: Extract<Command,{type:'location'}>['item']) {
    valid(item && text(item.id,80) && text(item.code,item.kind === 'gardu' ? 30 : 20) && text(item.name,120) && typeof item.active === 'boolean', 'Data lokasi tidak valid.')
    valid(['up3','ulp','gardu'].includes(item.kind), 'Jenis lokasi tidak valid.')
    const current = this.location(item.id)
    version(current ?? { version:0 },item.version)
    const parent = this.location(item.parent)
    valid(item.kind === 'up3' ? item.parent === null : parent?.kind === (item.kind === 'ulp' ? 'up3' : 'ulp') && (!item.active || parent.active), 'Induk lokasi tidak valid.')
    valid(!current || (current.kind === item.kind && current.parent === item.parent), 'Jenis dan induk lokasi tetap.')
    const code = item.code.trim().toUpperCase()
    valid(!this.data.locations.some(row => row.id !== item.id && row.kind === item.kind && row.parent === item.parent && row.code === code), 'Kode sudah dipakai di unit induk.')
    valid(item.active || !this.data.locations.some(row => row.parent === item.id && row.active), 'Nonaktifkan unit anak terlebih dahulu.')
    valid(item.active || !this.data.placements.some(row => row.gardu === item.id && !row.end), 'Pindahkan perangkat aktif terlebih dahulu.')
    const next: Location = { id:item.id, code, name:item.name.trim(), kind:item.kind, parent:item.parent, active:item.active, version:item.version+1 }
    if (current) Object.assign(current,next)
    else this.data.locations.push(next)
    this.record(user,'Simpan lokasi '+code,this.ownerOf(next))
  }

  private saveUser(actor: User, item: User) {
    valid(item && text(item.id,80) && text(item.name,120) && text(item.email,190) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email.trim()), 'Nama dan email akun wajib valid.')
    valid(['admin','operator','viewer','developer','uid','up3'].includes(item.role) && typeof item.active === 'boolean' && Array.isArray(item.up3), 'Peran dan cakupan tidak valid.')
    const current = this.data.users.find(user => user.id === item.id)
    version(current ?? {version:0},item.version)
    valid(item.id !== 'admin' || (item.active && item.role === 'admin'), 'Akun admin demo harus tetap aktif.')
    valid(item.id !== actor.id || (item.active && item.role === 'admin'), 'Akun sendiri harus tetap aktif sebagai admin.')
    const global = item.role === 'admin' || item.role === 'developer'
    const up3 = global ? [] : [...new Set(item.up3)]
    valid(global || (up3.length > 0 && up3.every(id => this.location(id)?.kind === 'up3')), 'Tentukan minimal satu UP3 yang valid.')
    valid(item.role !== 'up3' || up3.length === 1, 'Akun UP3 harus memiliki tepat satu UP3.')
    const email = item.email.trim().toLowerCase()
    valid(!this.data.users.some(row => row.id !== item.id && row.email === email), 'Email sudah dipakai.')
    const next: User = { id:item.id, name:item.name.trim(), email, role:item.role, up3, active:item.active, version:item.version+1 }
    if (current) Object.assign(current,next)
    else this.data.users.push(next)
    this.record(actor,'Simpan akun '+email)
  }
}

export class MockRegistry extends RegistryModel {
  constructor(telemetry?: TelemetryAdapter) {
    super(seedState(),telemetry)
  }
}
