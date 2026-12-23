const { generateKeyPairSync, randomBytes } = require('node:crypto')
const { writeFileSync } = require('node:fs')

const profiles = ['admin','operator','viewer','operator-regional','operator-slt','operator-kds',
  'operator-pkt','operator-tgl','viewer-smg','viewer-kds','viewer-pkt','viewer-tgl']
const passwords = Object.fromEntries(profiles.map(id=>[id+'@rigata.test',randomBytes(24).toString('base64url')]))
const { privateKey,publicKey } = generateKeyPairSync('ec',{namedCurve:'prime256v1'})
const settings = {
  RIGATA_AUTH_MODE:'development',
  RIGATA_DEV_PASSWORDS:JSON.stringify(passwords),
  RIGATA_OFFLINE_PRIVATE_KEY:privateKey.export({format:'der',type:'pkcs8'}).toString('base64url'),
  NEXT_PUBLIC_RIGATA_OFFLINE_VERIFY_KEY:publicKey.export({format:'der',type:'spki'}).toString('base64url'),
}
try {
  writeFileSync('.env.auth.local',Object.entries(settings).map(([key,value])=>key+"='"+value+"'").join('\n')+'\n',{mode:0o600,flag:'wx'})
  console.log('Konfigurasi autentikasi lokal dibuat. Password tidak ditampilkan.')
} catch (error) {
  if (error.code!=='EEXIST') throw error
  console.log('Konfigurasi autentikasi lokal sudah tersedia.')
}
