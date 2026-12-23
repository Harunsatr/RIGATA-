const { DatabaseSync } = require('node:sqlite')
const { createServer } = require('node:http')
const { createHash, timingSafeEqual } = require('node:crypto')

const DAY = 86400000
const identity = /^RGT-[A-Za-z0-9-]{1,28}$/
const eventKey = /^[A-Za-z0-9_-]{8,80}$/
const MAX_PENDING = 200000
const MAX_BODY = 512*1024

function valid(metric,now) {
  const id = metric?.tags?.device_id
  const fields = metric?.fields
  return metric?.name==='rigata_meter' && typeof id==='string' && identity.test(id) &&
    typeof fields?.event_id==='string' && eventKey.test(fields.event_id) &&
    Number.isSafeInteger(fields.measured_at_ms) && fields.measured_at_ms>=now-7*DAY && fields.measured_at_ms<=now+120000 &&
    Number.isFinite(fields.voltage) && fields.voltage>=0 && fields.voltage<=500 &&
    Number.isFinite(fields.current) && fields.current>=0 && fields.current<=2000
}

class Ledger {
  constructor(path, clock=Date.now) {
    this.clock = clock
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS events (
        device TEXT NOT NULL, event TEXT NOT NULL, source_ms INTEGER NOT NULL, slot INTEGER NOT NULL,
        voltage REAL NOT NULL, current REAL NOT NULL, received INTEGER NOT NULL, delivered INTEGER,
        PRIMARY KEY(device,event), UNIQUE(device,source_ms,slot)
      );
      CREATE INDEX IF NOT EXISTS outbox ON events (delivered,received);`)
    this.prior = this.db.prepare('SELECT source_ms,voltage,current FROM events WHERE device=? AND event=?')
    this.slot = this.db.prepare('SELECT coalesce(max(slot)+1,0) next FROM events WHERE device=? AND source_ms=?')
    this.insert = this.db.prepare('INSERT INTO events(device,event,source_ms,slot,voltage,current,received) VALUES(?,?,?,?,?,?,?)')
    this.pendingQuery = this.db.prepare('SELECT * FROM events WHERE delivered IS NULL ORDER BY received,device,event LIMIT ?')
    this.done = this.db.prepare('UPDATE events SET delivered=? WHERE device=? AND event=?')
    this.purge = this.db.prepare('DELETE FROM events WHERE delivered IS NOT NULL AND delivered<? AND source_ms<?')
    this.pendingCount = this.db.prepare('SELECT count(*) count FROM events WHERE delivered IS NULL')
  }

  transaction(operation) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  accept(metrics) {
    return this.transaction(()=>{
      const now = this.clock()
      let pending = this.pendingCount.get().count
      const result = { accepted:0,duplicates:0,rejected:0 }
      for (const metric of metrics) {
        if (!valid(metric,now)) { result.rejected++; continue }
        const { event_id:event,measured_at_ms:source,voltage,current } = metric.fields
        const device = metric.tags.device_id
        const old = this.prior.get(device,event)
        if (old) {
          if (old.source_ms===source && old.voltage===voltage && old.current===current) result.duplicates++
          else result.rejected++
          continue
        }
        if (pending>=MAX_PENDING) throw new Error('Outbox penuh.')
        const slot = this.slot.get(device,source).next
        if (slot>=1000000) { result.rejected++;continue }
        this.insert.run(device,event,source,slot,voltage,current,now)
        result.accepted++
        pending++
      }
      return result
    })
  }

  pending(limit=200) { return this.pendingQuery.all(limit) }
  delivered(rows) {
    const now = this.clock()
    this.transaction(()=>{ for (const row of rows) this.done.run(now,row.device,row.event) })
  }
  cleanup() {
    const threshold = this.clock()-31*DAY
    this.purge.run(threshold,threshold)
  }
  close() { this.db.close() }
}

function line(row) {
  const ns = BigInt(row.source_ms)*1000000n+BigInt(row.slot)
  return 'rigata_meter_event,device_id='+row.device+' voltage='+row.voltage+',current='+row.current+
    ',event_id='+JSON.stringify(row.event)+',measured_at_ms='+row.source_ms+'i '+ns
}

function worker(ledger, env, fetcher = fetch) {
  if (!env.RIGATA_INGEST_KEY || !env.RIGATA_INFLUX_WRITE_TOKEN) throw new Error('Konfigurasi worker belum lengkap.')
  const digest = value=>createHash('sha256').update(value).digest()
  const authorized = digest('Bearer '+env.RIGATA_INGEST_KEY)
  let writing = false

  async function drain() {
    if (writing) return
    const rows = ledger.pending()
    if (!rows.length) return
    writing = true
    try {
      const result = await fetcher('http://influxdb:8086/api/v2/write?org=rigata&bucket=rigata&precision=ns',{
        method:'POST',headers:{ Authorization:'Token '+env.RIGATA_INFLUX_WRITE_TOKEN,'Content-Type':'text/plain' },
        body:rows.map(line).join('\n'),signal:AbortSignal.timeout(5000),redirect:'error',
      })
      if (result.ok) ledger.delivered(rows)
    } catch {
      // Pending receipts are intentionally retained for the next delivery attempt.
    } finally {
      writing = false
    }
  }

  const service = createServer(async (request,response)=>{
    function send(code,data) {
      response.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'})
      response.end(JSON.stringify(data))
    }
    if (request.method!=='POST' || request.url!=='/metrics') return send(404,{status:'not found'})
    if (!timingSafeEqual(digest(request.headers.authorization ?? ''),authorized)) return send(401,{status:'unauthorized'})
    let payload
    try {
      let body = ''
      for await (const chunk of request) {
        body += chunk
        if (body.length>MAX_BODY) return send(413,{status:'too large'})
      }
      payload = JSON.parse(body)
      if (!Array.isArray(payload.metrics) || payload.metrics.length>1000) return send(400,{status:'invalid'})
    } catch {
      return send(400,{status:'invalid'})
    }
    try {
      send(200,ledger.accept(payload.metrics))
      void drain()
    } catch {
      send(503,{status:'retry'})
    }
  })
  return { service,drain }
}

if (require.main===module) {
  const ledger = new Ledger('/data/events.sqlite')
  const { service,drain } = worker(ledger,process.env)
  setInterval(()=>void drain(),2000)
  setInterval(()=>ledger.cleanup(),3600000)
  service.listen(8080,'0.0.0.0')
}
module.exports = { Ledger,worker,line }
