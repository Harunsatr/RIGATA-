import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { Pool, PoolConnection } from 'mysql2/promise'
import type { Mutation } from '@rigata/shared'
import { localPool } from './mysql-local'
import { emptyData, loadState, rows, saveChanges } from './mysql-store'
import { RegistryModel, seedState, type Provision, type RegistryAdapter, type RegistryState } from './registry'

function apiError(error: unknown): never {
  if (error instanceof HttpException) throw error
  if (typeof error==='object' && error && 'code' in error && error.code==='ER_DUP_ENTRY') {
    throw new ConflictException('Data bertentangan dengan aturan unik Registry.')
  }
  throw new ServiceUnavailableException('Penyimpanan MySQL lokal sedang tidak tersedia.')
}

export class MysqlRegistry implements RegistryAdapter {
  constructor(private readonly pool: Pool = localPool()) {}

  health() {
    return this.pool.query('SELECT generation FROM registry_meta WHERE id=1 AND seeded=TRUE').then(([result])=>{
      if (!Array.isArray(result) || !result.length) throw new ServiceUnavailableException('Registry MySQL belum disiapkan.')
    }).catch(apiError)
  }

  onModuleDestroy() { return this.pool.end() }

  async transaction<T>(write: boolean, operation: (db: PoolConnection,generation: string)=>Promise<T>) {
    let db: PoolConnection | undefined
    try {
      db = await this.pool.getConnection()
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      await db.query(write ? 'START TRANSACTION' : 'START TRANSACTION READ ONLY')
      // Serialize Registry commands so validation and relational updates share one committed state.
      const [meta] = await rows<{ generation:string }>(db,
        'SELECT generation FROM registry_meta WHERE id=1 AND seeded=TRUE'+(write?' FOR UPDATE':''))
      if (!meta) throw new ServiceUnavailableException('Registry MySQL belum disiapkan.')
      const result = await operation(db,meta.generation)
      await db.commit()
      return result
    } catch (error) {
      if (db) await db.rollback().catch(()=>undefined)
      apiError(error)
    } finally {
      db?.release()
    }
  }

  snapshot(actor: string) {
    return this.transaction(false,async (db,generation)=>
      new RegistryModel(await loadState(db,generation,true)).snapshot(actor))
  }

  detail(actor: string,id: string) {
    return this.transaction(false,async (db,generation)=>
      new RegistryModel(await loadState(db,generation,false)).detail(actor,id))
  }

  private async write<T>(actor: string, key: string | undefined, operation: (model: RegistryModel)=>T) {
    return this.transaction(true,async (db,generation)=>{
      const state = await loadState(db,generation,false)
      const before = structuredClone(state.data)
      if (key) {
        const [receipt] = await rows<{ fingerprint:string }>(db,`SELECT s.fingerprint FROM sync_operations s
          JOIN users u ON u.id=s.actor_id WHERE u.public_id=? AND s.operation_key=?`,[actor,key])
        if (receipt) {
          state.receipts.set(actor+':'+key,receipt.fingerprint)
          return operation(new RegistryModel(state))
        }
      }

      const result = operation(new RegistryModel(state))
      await saveChanges(db,before,state,actor)
      if (key) {
        const fingerprint = state.receipts.get(actor+':'+key)
        if (!fingerprint) throw new Error('Receipt sincronisasi tidak tersedia.')
        await db.execute(`INSERT INTO sync_operations (actor_id,operation_key,fingerprint)
          VALUES ((SELECT id FROM users WHERE public_id=?),?,?)`,[actor,key,fingerprint])
      }
      return result
    })
  }

  mutate(actor: string, body: Mutation) {
    const key = typeof body?.key==='string' && /^[a-zA-Z0-9-]{16,80}$/.test(body.key) ? body.key : undefined
    return this.write(actor,key,model=>model.mutate(actor,body))
  }

  provision(actor: string, body: Provision) {
    return this.write(actor,undefined,model=>model.provision(actor,body))
  }

  async sessionActor(hash: string) {
    try {
      const [result] = await this.pool.execute(`SELECT u.public_id id, s.expires_at expiresAt FROM auth_sessions s JOIN users u ON s.user_id=u.id
        WHERE s.key_hash=? AND s.expires_at>UTC_TIMESTAMP(3) AND u.aktif=TRUE`,[hash])
      const row = (result as { id:string;expiresAt:Date }[])[0]
      return row && {id:row.id,expiresAt:row.expiresAt.getTime()}
    } catch (error) {
      apiError(error)
    }
  }

  replaceSession(hash: string, previous: string | undefined, actor: string, expiresAt: number, expectedHash: string) {
    return this.transaction(true,async db=>{
      const [account] = await rows<{ hash:string;active:number }>(db,
        'SELECT password_hash hash,aktif active FROM users WHERE public_id=?',[actor])
      if (!account?.active || account.hash!==expectedHash) throw new UnauthorizedException()
      await db.execute('DELETE FROM auth_sessions WHERE expires_at<=UTC_TIMESTAMP(3) OR key_hash=?',[previous ?? ''])
      await db.execute(`INSERT INTO auth_sessions (key_hash,user_id,expires_at)
        VALUES (?,(SELECT id FROM users WHERE public_id=?),?)`,[hash,actor,new Date(expiresAt)])
      await db.execute('UPDATE users SET last_login=UTC_TIMESTAMP(3) WHERE public_id=?',[actor])
    })
  }

  credentials(email: string) {
    return this.transaction(false,async db=>
      (await rows<{id:string;hash:string;active:number}>(db,
        'SELECT public_id id,password_hash hash,aktif active FROM users WHERE email=?',[email]))[0])
  }

  revokeSession(hash: string) {
    return this.transaction(true,async db=>{ await db.execute('DELETE FROM auth_sessions WHERE key_hash=?',[hash]) })
  }

  changePassword(actor: string,id: string, hash: string) {
    return this.transaction(true,async db=>{
      const model = new RegistryModel(await loadState(db,'',false))
      if (model.user(actor).role!=='admin') throw new ForbiddenException()
      const [target] = await rows<{id:string}>(db,'SELECT public_id id FROM users WHERE public_id=?',[id])
      if (!target) throw new NotFoundException('Akun tidak ditemukan.')
      await db.execute('UPDATE users SET password_hash=? WHERE public_id=?',[hash,id])
      await db.execute('DELETE s FROM auth_sessions s JOIN users u ON s.user_id=u.id WHERE u.public_id=?',[id])
    })
  }
}

export async function initializeRegistry(pool: Pool, schema: string): Promise<boolean> {
  const db = await pool.getConnection()
  let locked = false
  try {
    const [result] = await rows<{ acquired:number }>(db,
      "SELECT GET_LOCK(CONCAT('rigata-init:',DATABASE()),30) acquired")
    locked = result?.acquired===1
    if (!locked) throw new Error('Gagal mendapatkan kunci schema lokal.')
    for (const statement of schema.split(';').map(part=>part.trim()).filter(Boolean)) {
      await db.query(statement)
    }
    const [roleColumn] = await rows<{ definition:string }>(db,`SELECT COLUMN_TYPE definition FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='peran'`)
    if (!roleColumn.definition.includes("'developer'")) {
      await db.query("ALTER TABLE users MODIFY peran ENUM('admin','operator','viewer','developer','uid','up3') NOT NULL DEFAULT 'operator'")
    }
    const [foreignKey] = await rows<{ present:number }>(db,`SELECT COUNT(*) present
      FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE()
      AND TABLE_NAME='devices' AND CONSTRAINT_NAME='fk_dev_placement'`)
    if (!foreignKey.present) {
      await db.query(`ALTER TABLE devices ADD CONSTRAINT fk_dev_placement FOREIGN KEY (placement_aktif_id,id)
        REFERENCES placements(id,device_pk)`)
    }
    await db.beginTransaction()
    await db.execute('INSERT INTO registry_meta (id,generation) VALUES (1,?) ON DUPLICATE KEY UPDATE id=id',[randomUUID()])
    const [meta] = await rows<{ generation:string; seeded:number }>(db,'SELECT generation,seeded FROM registry_meta WHERE id=1 FOR UPDATE')
    if (!meta.seeded) {
      if (['development','test'].includes(process.env.RIGATA_AUTH_MODE ?? '')) {
        const state: RegistryState = seedState(meta.generation)
        await saveChanges(db,emptyData(),state)
      }
      await db.execute('UPDATE registry_meta SET seeded=TRUE WHERE id=1')
    }
    await db.commit()
    return !meta.seeded
  } catch (error) {
    await db.rollback().catch(()=>undefined)
    throw error
  } finally {
    try {
      if (locked) await db.query("SELECT RELEASE_LOCK(CONCAT('rigata-init:',DATABASE()))")
    } finally {
      db.release()
    }
  }
}
