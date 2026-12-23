import type { Device, Location, LocationKind, Placement, User } from '@rigata/shared'

export const demoUsers: User[] = [
  { id: 'admin', name: 'Dimas Pratama', email: 'admin@rigata.test', role: 'admin', up3: [], active: true, version: 1 },
  { id: 'operator', name: 'Rina Kusuma', email: 'operator@rigata.test', role: 'operator', up3: ['smg'], active: true, version: 1 },
  { id: 'viewer', name: 'Fajar Nugraha', email: 'viewer@rigata.test', role: 'viewer', up3: ['slt'], active: true, version: 1 },
  ...(['slt','kds','pkt','tgl'] as const).map(up3 => account('operator',up3)),
  ...(['smg','kds','pkt','tgl'] as const).map(up3 => account('viewer',up3)),
  { id:'operator-regional', name:'Operator Regional', email:'operator-regional@rigata.test', role:'operator', up3:['smg','slt'], active:true, version:1 },
]
function account(role: 'operator' | 'viewer', up3: string): User {
  const id = role + '-' + up3
  return { id, name:(role === 'operator' ? 'Operator ' : 'Viewer ') + up3.toUpperCase(), email:id+'@rigata.test', role, up3:[up3], active:true, version:1 }
}
function location(id: string, kind: LocationKind, code: string, name: string, parent: string | null): Location {
  return { id, kind, code, name, parent, active: true, version: 1 }
}
export function seed(now: number) {
  const locations = [
    location('smg','up3','UP3-SMG','Semarang',null),
    location('slt','up3','UP3-SLT','Salatiga',null),
    location('smt','ulp','ULP-SMT','Semarang Tengah','smg'),
    location('bny','ulp','ULP-BNY','Banyumanik','smg'),
    location('slt-k','ulp','ULP-SLK','Salatiga Kota','slt'),
    location('g1','gardu','GDU-012','Simpang Lima','smt'),
    location('g2','gardu','GDU-018','Pandanaran','smt'),
    location('g3','gardu','GDU-024','Tembalang','bny'),
    location('g4','gardu','GDU-031','Sidomukti','slt-k'),
    location('g5','gardu','GDU-042','Kalibanteng','smt'),
  ]
  const regions = [
    { id:'smg',name:'Semarang',units:[['smt','Semarang Tengah','Miroto','Brumbungan'],['bny','Banyumanik','Srondol','Pedalangan','Sumurboto','Padangsari'],['smg-b','Semarang Barat','Krapyak','Manyaran','Ngemplak','Kembangarum','Bojongsalaman']] },
    { id:'slt',name:'Salatiga',units:[['slt-k','Salatiga Kota','Kutowinangun','Mangunsari','Dukuh','Gendongan'],['slt-a','Ambarawa','Panjang','Kupang','Pasekan','Lodoyong','Tambakboyo'],['slt-b','Bringin','Rembes','Gogodalem','Popongan','Tempuran','Tanjung']] },
    { id:'kds',name:'Kudus',units:[['kds-k','Kudus Kota','Barongan','Demaan','Panjunan','Mlati','Sunggingan'],['kds-j','Jekulo','Hadipolo','Tanjungrejo','Bulung','Klaling','Gondoharum'],['kds-m','Mejobo','Jepang','Payaman','Temulus','Kesambi','Gulang']] },
    { id:'pkt',name:'Pekalongan',units:[['pkt-k','Pekalongan Kota','Krapyak','Panjang','Klego','Noyontaansari','Jenggot'],['pkt-w','Wiradesa','Pekuncen','Kepatihan','Mayangan','Delegtukang','Kadipaten'],['pkt-kj','Kajen','Nyamok','Tanjungkulon','Kutorejo','Sabarwangi','Sinangohprendeng']] },
    { id:'tgl',name:'Tegal',units:[['tgl-k','Tegal Kota','Panggung','Mintaragen','Kraton','Debong','Margadana'],['tgl-s','Slawi','Kudaile','Kalisapu','Dukuhsalam','Procot','Dukuhwringin'],['tgl-a','Adiwerna','Kalimati','Tembok','Pesarean','Kedungsukun','Harjosari']] },
  ]
  for (const region of regions) {
    if (!locations.some(item=>item.id===region.id)) {
      locations.push(location(region.id,'up3','UP3-'+region.id.toUpperCase(),region.name,null))
    }
    for (const [id,name,...stations] of region.units) {
      if (!locations.some(item=>item.id===id)) locations.push(location(id,'ulp','ULP-'+id.toUpperCase(),name,region.id))
      stations.forEach((station,index) => {
        locations.push(location(id+'-g'+(index+1),'gardu','SIM-'+id.toUpperCase()+'-'+(index+1),station,id))
      })
    }
  }
  const ids = ['7f3a9c2e','b21e40d7','5c98af10','a64d812b','3e19b02c','c8a712df','d914ec20','4fe3b1a8','a8897bc0','b7e18d52','538ca9e1','76ff209b']
  const names = ['Meter Simpang Lima','Meter Pandanaran','Meter Tembalang','Meter Sidomukti','Meter Kalibanteng','Meter Imam Bonjol','Meter Diponegoro','Meter Pleburan','Meter Setiabudi','Meter Gajahmungkur','Meter Salatiga','Meter Cadangan']
  const stations = ['g1','g2','g3','g4','g5','g1','g2','g1','g3','g5','g4']
  const devices: Device[] = ids.map((id,i) => ({
    id: 'RGT-'+id, name: names[i], owner: stations[i] === 'g4' ? 'slt' : 'smg', ct: 200,
    status: i === 11 ? 'baru' : i === 8 ? 'rusak' : 'aktif',
    lastSeen: i === 11 ? null : new Date(now - ([2,8,9].includes(i) ? 900_000 : 20_000)).toISOString(), version: 1,
  }))
  const placements: Placement[] = stations.map((gardu,i) => ({
    id: 'p'+i, deviceId: devices[i].id, gardu, start: new Date(now-432_000_000).toISOString(), end: null, note: 'Penempatan awal'
  }))
  placements.push({ id:'previous', deviceId:devices[0].id, gardu:'g5', start:new Date(now-1_640_000_000).toISOString(), end:placements[0].start, note:'Inspeksi berkala' })
  const start = new Date(now-432_000_000).toISOString()
  const ctRatios = [100,200,300,400]
  for (const station of locations.filter(item=>item.kind==='gardu')) {
    const unit = locations.find(item=>item.id===station.parent)!
    const installed = placements.filter(row=>row.gardu===station.id && row.end===null).length
    for (let slot=installed;slot<3;slot++) {
      const sequence = devices.length
      const id = 'RGT-SIM-'+String(sequence+1).padStart(4,'0')
      const status = sequence%17===0 ? 'baru' : sequence%13===0 ? 'rusak' : sequence%9===0 ? 'nonaktif' : 'aktif'
      const age = status==='aktif' && sequence%4!==0 ? 25_000 : 900_000
      devices.push({
        id, name:station.name+' · Meter '+(slot+1), owner:unit.parent!, ct:ctRatios[sequence%ctRatios.length],
        status, lastSeen:status==='baru' ? null : new Date(now-age).toISOString(), version:1,
      })
      placements.push({ id:'sim-'+sequence, deviceId:id, gardu:station.id, start, end:null, note:'Penempatan simulasi' })
    }
  }
  return { locations, devices, placements, users: structuredClone(demoUsers) }
}
