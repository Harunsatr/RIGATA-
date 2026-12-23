import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { localPool } from './mysql-local'
import { initializeRegistry } from './mysql-registry'
import { devPasswords, emailKey, hashPassword, validEmail, validPassword } from './authentication'
import { demoUsers } from './seed'

async function main() {
  const schema = await readFile(resolve(__dirname,'../../../infra/mysql/schema.sql'),'utf8')
  const pool = localPool()
  try {
    const seeded = await initializeRegistry(pool,schema)
    const passwords = devPasswords()
    for (const user of demoUsers) {
      if (!passwords[user.email]) continue
      const [result] = await pool.execute("SELECT public_id FROM users WHERE public_id=? AND email=? AND password_hash='!demo-only'",
        [user.id,user.email])
      if (!Array.isArray(result) || !result.length) continue
      await pool.execute("UPDATE users SET password_hash=? WHERE public_id=? AND email=? AND password_hash='!demo-only'",
        [await hashPassword(passwords[user.email]),user.id,user.email])
    }
    const initialEmail = process.env.RIGATA_BOOTSTRAP_ADMIN_EMAIL
    const initialPassword = process.env.RIGATA_BOOTSTRAP_ADMIN_PASSWORD
    if (initialEmail || initialPassword) {
      if (!validEmail(initialEmail) || !validPassword(initialPassword)) throw new Error('Konfigurasi admin awal tidak valid.')
      const [admins] = await pool.query("SELECT id FROM users WHERE peran='admin' LIMIT 1")
      if (Array.isArray(admins) && !admins.length) {
        await pool.execute("INSERT INTO users (public_id,email,nama,password_hash,peran) VALUES ('admin',?,'Administrator',?,'admin')",
          [emailKey(initialEmail),await hashPassword(initialPassword)])
      }
    }
    console.log(seeded ? 'Schema Registry lokal siap.' : 'Schema sudah tersedia; histori dan versi dipertahankan.')
  } finally {
    await pool.end()
  }
}

void main().catch(error=>{
  const code = typeof error?.code==='string' && /^[A-Z0-9_]+$/.test(error.code) ? ' ('+error.code+')' : ''
  console.error('Inisialisasi MySQL lokal gagal'+code+'.')
  process.exitCode = 1
})
