import type { Reading, Snapshot } from '@rigata/shared'
import { historicalTelemetry } from './historical-telemetry'

const identity = /^RGT-[A-Za-z0-9-]{1,28}$/

export function parseReadings(csv: string, allowed: Set<string>) {
  const readings: Record<string,Reading[]> = Object.create(null)
  let columns: string[] = []
  for (const line of csv.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue
    // Flux emits only numeric values, ISO times and our restricted device IDs in these columns.
    const values = line.split(',')
    if (values.includes('_time') && values.includes('device_id')) {
      columns = values
      continue
    }
    const id = values[columns.indexOf('device_id')]
    const at = values[columns.indexOf('_time')]
    const voltage = values[columns.indexOf('voltage')]
    const current = values[columns.indexOf('current')]
    if (!allowed.has(id) || !Number.isFinite(Date.parse(at)) || !voltage || !current) continue
    if (!Number.isFinite(Number(voltage)) || !Number.isFinite(Number(current))) continue
    const samples = readings[id] ??= []
    samples.push({ at:new Date(at).toISOString(),voltage:Number(voltage),current:Number(current) })
  }
  for (const samples of Object.values(readings)) samples.sort((a,b)=>a.at.localeCompare(b.at))
  return readings
}

export function withLiveTelemetry(env = process.env, query = fetch) {
  const token = env.RIGATA_INFLUX_READ_TOKEN
  const port = Number(env.RIGATA_INFLUX_PORT ?? 8086)
  if (token && (!Number.isInteger(port) || port<1 || port>65535)) throw new Error('Port InfluxDB lokal tidak valid.')

  return async (snapshot: Snapshot): Promise<Snapshot> => {
    const simulated = () => ({...snapshot,telemetry:historicalTelemetry(snapshot,snapshot.telemetry)})
    if (!token) return simulated()
    const allowed = new Set(snapshot.devices.map(device=>device.id).filter(id=>identity.test(id)))
    if (allowed.size===0) return { ...snapshot, telemetry:{}, telemetrySource:'mqtt' }
    const flux = `
from(bucket: "rigata")
 |> range(start: -24h)
 |> filter(fn: (r) => (r._measurement == "rigata_meter" or r._measurement == "rigata_meter_event") and (r._field == "voltage" or r._field == "current"))
 |> filter(fn: (r) => contains(value: r.device_id, set: ${JSON.stringify([...allowed])}))
 |> group(columns: ["device_id"])
 |> pivot(rowKey: ["_time", "_measurement"], columnKey: ["_field"], valueColumn: "_value")
 |> sort(columns: ["_time"], desc: true)
 |> limit(n: 240)
 |> keep(columns: ["device_id", "_time", "voltage", "current"])`
    try {
      const response = await query('http://127.0.0.1:'+port+'/api/v2/query?org=rigata',{
        method:'POST',headers:{ Authorization:'Token '+token,Accept:'text/csv','Content-Type':'application/vnd.flux' },
        body:flux,signal:AbortSignal.timeout(3500),redirect:'error',
      })
      if (!response.ok) throw new Error('InfluxDB tidak tersedia.')
      const telemetry = historicalTelemetry(snapshot,parseReadings(await response.text(),allowed))
      return {
        ...snapshot, telemetry, telemetrySource:'mqtt',
        devices:snapshot.devices.map(device=>({...device,lastSeen:telemetry[device.id]?.at(-1)?.at ?? null})),
      }
    } catch {
      return { ...simulated(), telemetrySource:'fallback' }
    }
  }
}
