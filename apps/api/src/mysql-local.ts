import { createPool } from 'mysql2/promise'

export function localPool(env = process.env) {
  const host = env.RIGATA_MYSQL_HOST ?? '127.0.0.1'
  if (host !== '127.0.0.1' && host !== '::1') throw new Error('MySQL RIGATA hanya menerima alamat loopback numerik.')
  const port = Number(env.RIGATA_MYSQL_PORT ?? 3308)
  const database = env.RIGATA_MYSQL_DATABASE ?? 'rigata_local'
  const user = env.RIGATA_MYSQL_USER
  const password = env.RIGATA_MYSQL_PASSWORD
  if (!Number.isInteger(port) || port<1 || port>65535 || !/^rigata_[a-z0-9_]{1,48}$/.test(database) || !user || !password) {
    throw new Error('Konfigurasi MySQL lokal RIGATA belum lengkap.')
  }
  return createPool({
    host, port, database, user, password,
    allowPublicKeyRetrieval:true,
    timezone:'Z', charset:'UTF8MB4_0900_AS_CS', connectTimeout:5000, connectionLimit:8,
  })
}
