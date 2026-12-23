import type { Snapshot } from '@rigata/shared'

function positive(value: string | undefined, fallback: number) {
  const safe = Number(value)
  return Number.isSafeInteger(safe) && safe>0 ? safe : fallback
}
export const OFFLINE_BYTES = positive(process.env.NEXT_PUBLIC_RIGATA_OFFLINE_BYTES,8*1024*1024)
export const SNAPSHOT_MS = positive(process.env.NEXT_PUBLIC_RIGATA_SNAPSHOT_MS,60*60_000)
export const SHELL_BYTES = positive(process.env.NEXT_PUBLIC_RIGATA_SHELL_BYTES,16*1024*1024)
export const SHELL_MS = positive(process.env.NEXT_PUBLIC_RIGATA_SHELL_MS,7*24*60*60_000)
export const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length
const pinned = process.env.NEXT_PUBLIC_RIGATA_OFFLINE_VERIFY_KEY
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
let verifier: Promise<CryptoKey> | undefined

export function retainedUntil(snapshot: Snapshot) {
  return snapshot.offline ? Math.min(snapshot.offline.expiresAt,Date.parse(snapshot.at)+SNAPSHOT_MS) : 0
}
export async function validOffline(snapshot: Snapshot,id: string,now = Date.now()) {
  if (!pinned || !snapshot.offline || snapshot.user.id!==id) return false
  const until = retainedUntil(snapshot)
  if (!Number.isFinite(until) || until<=now || Date.parse(snapshot.at)>now+60_000) return false
  try {
    const {offline,...value} = snapshot
    verifier ??= crypto.subtle.importKey('spki',decode(pinned),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    const payload = new TextEncoder().encode(JSON.stringify({ snapshot:value,expiresAt:offline.expiresAt }))
    return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await verifier,decode(offline.signature),payload)
  } catch {
    return false
  }
}
