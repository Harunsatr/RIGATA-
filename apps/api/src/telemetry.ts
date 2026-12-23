import type { Reading } from '@rigata/shared'

export interface TelemetryAdapter {
  readings(deviceId: string, now: number): Reading[]
}

export class SimulatedTelemetry implements TelemetryAdapter {
  readings(deviceId: string, now: number): Reading[] {
    const seed = [...deviceId].reduce((sum, character) => sum + character.charCodeAt(0), 0)
    return Array.from({ length: 24 }, (_, i) => ({
      at: new Date(Math.floor(now / 3600000) * 3600000 - (23-i)*3600000).toISOString(),
      voltage: Math.round((220 + 3*Math.sin(i*.65 + seed) + 2*Math.cos(i*2.3))*10)/10,
      current: Math.round((32 + 5*Math.sin(i*.4+seed))*10)/10,
    }))
  }
}
