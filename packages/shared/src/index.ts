export * from './modules'
export type Role = 'admin' | 'operator' | 'viewer' | 'developer' | 'uid' | 'up3'
export type DeviceStatus = 'baru' | 'aktif' | 'nonaktif' | 'rusak'
export type LocationKind = 'up3' | 'ulp' | 'gardu'
export interface Location { id: string; code: string; name: string; kind: LocationKind; parent: string | null; active: boolean; version: number }
export interface User { id: string; name: string; email: string; role: Role; up3: string[]; active: boolean; version: number }
export interface Device { id: string; name: string; owner: string; ct: number; status: DeviceStatus; lastSeen: string | null; version: number; placementState?: 'installed' | 'warehouse' | 'restricted' }
export interface Placement { id: string; deviceId: string; gardu: string; start: string; end: string | null; note: string; endNote?: string }
export interface Audit { id: string; at: string; actor: string; action: string; owner?: string }
export interface Reading { at: string; voltage: number; current: number; location?: { up3: string; ulp: string; gardu: string } | null }
export interface Snapshot { user: User; devices: Device[]; locations: Location[]; placements: Placement[]; users: User[]; audit: Audit[]; telemetry: Record<string, Reading[]>; at: string; generation: string; telemetrySource?: 'mqtt' | 'fallback'; offline?: { expiresAt: number; signature: string } }
export type Command =
  | { type: 'move'; deviceId: string; version: number; gardu: string; note: string; transfer?: boolean }
  | { type: 'withdraw'; deviceId: string; version: number; note: string }
  | { type: 'edit'; deviceId: string; version: number; name: string; ct: number; status: DeviceStatus }
  | { type: 'location'; item: Location }
  | { type: 'user'; item: User }
export interface Mutation { key: string; command: Command; generation: string }
export const MQTT_TOPIC = 'rigata/data/'
export const ONLINE_MS = 120_000
