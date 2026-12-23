const { spawn } = require('node:child_process')

const modes = {
  auto: 'npm run start:apps',
  start: 'npm run start:apps',
  test: 'npm run test',
  build: 'npm run build:apps',
  init: 'node apps/api/dist/mysql-init.js',
  dev: 'npm run dev:apps',
}
const mode = process.argv[2]
if (!Object.hasOwn(modes,mode)) throw new Error('Mode konfigurasi MySQL tidak valid.')
const explicitTestDatabase = process.env.RIGATA_MYSQL_DATABASE
const explicitStorage = process.env.RIGATA_STORAGE
try {
  process.loadEnvFile('.env.mysql.local')
} catch (error) {
  if (!['auto','build','dev'].includes(mode) || error.code!=='ENOENT') throw error
}
try { process.loadEnvFile('.env.auth.local') } catch (error) { if (error.code!=='ENOENT') throw error }
delete process.env.RIGATA_MYSQL_ROOT_PASSWORD
if (mode==='start' || mode==='test') process.env.RIGATA_STORAGE = 'mysql'
if (mode==='dev') process.env.RIGATA_STORAGE = explicitStorage ?? 'mock'
if (mode==='build') {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('RIGATA_') && /PASSWORD|PRIVATE_KEY|SECRET|TOKEN/.test(name)) delete process.env[name]
  }
}
if (mode==='test') {
  if (!explicitTestDatabase || !/^rigata_(verify|test_[a-z0-9_]+)$/.test(explicitTestDatabase)) {
    throw new Error('Atur RIGATA_MYSQL_DATABASE ke schema verifikasi khusus sebelum test:mysql.')
  }
  process.env.RIGATA_TEST_STORAGE = 'mysql'
}
const child = spawn(modes[mode],{shell:true,stdio:'inherit',env:process.env})
child.on('exit',code=>{process.exitCode=code ?? 1})
child.on('error',()=>{console.error('Gagal menjalankan npm.');process.exitCode=1})
