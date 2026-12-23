import { MysqlRegistrySchema } from './mysql'
new MysqlRegistrySchema().inspect().then(rows => console.table(rows)).catch((error: unknown) => {
  console.error(error instanceof Error && error.message === 'unconfigured'
    ? 'Konfigurasi MySQL tidak tersedia. Gunakan adapter mock.'
    : 'Pemeriksaan MySQL read-only gagal. Detail koneksi disembunyikan.')
  process.exitCode = 1
})
