import type { Reading, Snapshot } from '@rigata/shared'

interface Interval {
  start: number
  end: number
  location: NonNullable<Reading['location']>
}

export function historicalTelemetry(snapshot: Snapshot, readings: Snapshot['telemetry']) {
  const locations = new Map(snapshot.locations.map(item=>[item.id,item]))
  const byDevice = new Map<string,Interval[]>()
  for (const row of snapshot.placements) {
    const gardu = locations.get(row.gardu)
    const ulp = gardu?.parent ? locations.get(gardu.parent) : undefined
    const up3 = ulp?.parent ? locations.get(ulp.parent) : undefined
    if (!gardu || !ulp || !up3) continue
    const intervals = byDevice.get(row.deviceId) ?? []
    intervals.push({
      start:Date.parse(row.start),end:row.end ? Date.parse(row.end) : Infinity,
      location:{gardu:gardu.id,ulp:ulp.id,up3:up3.id},
    })
    byDevice.set(row.deviceId,intervals)
  }
  for (const rows of byDevice.values()) rows.sort((a,b)=>a.start-b.start)

  const results: Snapshot['telemetry'] = Object.create(null)
  for (const device of snapshot.devices) {
    const intervals = byDevice.get(device.id) ?? []
    const samples: Reading[] = []
    for (const point of readings[device.id] ?? []) {
      const time = Date.parse(point.at)
      if (!Number.isFinite(time)) continue
      let low = 0
      let high = intervals.length
      while (low<high) {
        const mid = (low+high)>>>1
        if (intervals[mid].start<=time) low = mid+1
        else high = mid
      }
      const interval = intervals[low-1]
      const location = interval && time<interval.end ? interval.location : null
      if (location || snapshot.user.role==='admin') samples.push({...point,location})
    }
    if (samples.length) results[device.id] = samples
  }
  return results
}
