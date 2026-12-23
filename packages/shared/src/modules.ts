export const modules = {
  monitor: { label: 'Monitor', fields: ['voltage_ln', 'voltage_ll', 'current', 'terminal_1', 'terminal_2', 'terminal_3', 'terminal_4', 'terminal_5', 'frequency', 'power_factor', 'power', 'active_energy', 'reactive_energy', 'apparent_energy', 'thd_voltage', 'thd_current', 'temperature', 'humidity', 'alarm', 'unbalance'] },
  settings: { label: 'Settings', fields: ['parameter', 'value'] },
  wifi: { label: 'WiFi', fields: ['status', 'signal_dbm'] },
  grafik: { label: 'Grafik', fields: ['metric', 'value'] },
  'data-log': { label: 'Data Log', fields: ['event', 'detail'] },
  notifikasi: { label: 'Notifikasi', fields: ['severity', 'message'] },
  kalibrasi: { label: 'Kalibrasi', fields: ['parameter', 'value'] },
  ota: { label: 'OTA', fields: ['firmware_version', 'status'] },
} as const

export type ModuleId = keyof typeof modules
export type ModuleRow = { device_id: string; timestamp: string } & Record<string, string | number>
export type ModuleUpload = { key: string; baseVersion: number; up3: string; module: ModuleId; rows: ModuleRow[] }
export type ModuleVersion = ModuleUpload & { version: number; actor: string; at: string; source?: string; sourceSwitch?: boolean }
export const moduleIds = Object.keys(modules) as ModuleId[]
