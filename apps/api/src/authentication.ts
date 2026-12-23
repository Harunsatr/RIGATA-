import { createPrivateKey, createPublicKey, randomBytes, scrypt, sign, timingSafeEqual } from 'node:crypto'
import { HttpException, UnauthorizedException } from '@nestjs/common'
import type { Snapshot } from '@rigata/shared'

const scryptOptions = { N:32768,r:8,p:3,maxmem:64*1024*1024 }
const dummy = 'scrypt:'+'0'.repeat(32)+':'+'0'.repeat(128)
export const SESSION_MS = 8*60*60*1000
export const emailKey = (value: string) => value.trim().toLowerCase()
export const validEmail = (value: unknown): value is string =>
  typeof value==='string' && value.length<=190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
export const validPassword = (value: unknown): value is string =>
  typeof value==='string' && value.length>=12 && value.length<=256

function derive(password: string,salt: Buffer) {
  return new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,64,scryptOptions,(error,result)=>
    error ? reject(error) : resolve(result)))
}

export async function hashPassword(password: string) {
  if (!validPassword(password)) throw new Error('Gunakan password 12–256 karakter.')
  const salt = randomBytes(16)
  return 'scrypt:'+salt.toString('hex')+':'+(await derive(password,salt)).toString('hex')
}
export async function verifyPassword(password: string,stored?: string) {
  const usable = typeof stored==='string' && /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(stored)
  const [,salt,digest] = (usable ? stored : dummy).split(':')
  return timingSafeEqual(await derive(password,Buffer.from(salt,'hex')),Buffer.from(digest,'hex')) && usable
}

export function devPasswords(env = process.env): Record<string,string> {
  if (!['development','test'].includes(env.RIGATA_AUTH_MODE ?? '')) return {}
  const parsed = JSON.parse(env.RIGATA_DEV_PASSWORDS ?? '{}') as Record<string,unknown>
  return Object.fromEntries(Object.entries(parsed).filter(([email,password])=>validEmail(email)&&validPassword(password))) as Record<string,string>
}

export class LoginLimit {
  private readonly windows = new Map<string,{ count:number;Until:number }>()
  constructor(private readonly clock = Date.now) {}

  consume(ip: string,email: string) {
    const now = this.clock()
    for (const [key,item] of this.windows) if (item.Until<=now) this.windows.delete(key)
    const keys = [['ip:'+ip,60],['email:'+email,6]] as const
    for (const [key,limit] of keys) {
      if ((this.windows.get(key)?.count ?? 0)>=limit) throw new HttpException('Terlalu banyak percobaan. Coba kembali dalam 15 menit.',429)
    }
    for (const [key] of keys) {
      const item = this.windows.get(key) ?? { count:0,Until:now+15*60_000 }
      item.count++
      this.windows.set(key,item)
    }
  }

  clear(email: string) { this.windows.delete('email:'+email) }
}

export function signOffline(env = process.env) {
  const encoded = env.RIGATA_OFFLINE_PRIVATE_KEY
  const key = encoded ? createPrivateKey({key:Buffer.from(encoded,'base64url'),format:'der',type:'pkcs8'}) : undefined
  if (key && (key.asymmetricKeyType!=='ec' || key.asymmetricKeyDetails?.namedCurve!=='prime256v1')) {
    throw new Error('Kunci offline harus EC P-256.')
  }
  const publicKey = key ? createPublicKey(key).export({format:'der',type:'spki'}).toString('base64url') : undefined
  const maxMinutes = Number(env.RIGATA_OFFLINE_MINUTES ?? 60)
  if (!Number.isFinite(maxMinutes) || maxMinutes<=0 || maxMinutes>480) throw new Error('RIGATA_OFFLINE_MINUTES tidak valid.')
  return (snapshot: Snapshot, sessionExpiry: number): Snapshot => {
    if (!key || !publicKey) return snapshot
    const expiresAt = Math.min(Date.now()+maxMinutes*60_000,sessionExpiry)
    const payload = Buffer.from(JSON.stringify({ snapshot,expiresAt }))
    const signature = sign('sha256',payload,{key,dsaEncoding:'ieee-p1363'}).toString('base64url')
    return { ...snapshot,offline:{ expiresAt,signature } }
  }
}

export const invalidLogin = () => new UnauthorizedException('Email atau password tidak valid.')
