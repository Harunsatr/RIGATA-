'use client'
import { useId, useState } from 'react'
import type { Reading, Snapshot } from '@rigata/shared'

export function Chart({ readings,source,locations }: { readings: Reading[]; source?: Snapshot['telemetrySource']; locations: Snapshot['locations'] }) {
  const [metric,setMetric] = useState<'voltage' | 'current'>('voltage')
  const [selected,setSelected] = useState<number | null>(null)
  const gradient = useId()
  const low = metric === 'voltage' ? 210 : 20
  const step = 5
  const max = low+step*4
  const unit = metric === 'voltage' ? 'V' : 'A'
  const width = 700
  const height = 174
  const x = (i: number) => 42+i*(width-54)/Math.max(1,readings.length-1)
  const y = (value: number) => 12+(max-value)/(max-low)*(height-40)
  const points = readings.map((reading,i) => [x(i),y(reading[metric])] as const)
  const path = points.map(([px,py],i) => (i ? 'L' : 'M')+px+','+py).join(' ')
  const active = selected === null ? readings.length-1 : Math.min(selected,readings.length-1)
  const current = readings[active]
  const names = new Map(locations.map(item=>[item.id,item.name]))
  const place = current?.location
  const historicLabel = place ? [names.get(place.up3),names.get(place.ulp),names.get(place.gardu)].join(' / ') : 'Tanpa penempatan pada waktu ukur'
  return <div className="chart">
    <div className="chart-head">
      <div><h3>Tren telemetri</h3><p>24 jam terakhir · {source==='mqtt'?'Simulator MQTT':source==='fallback'?'Simulasi lokal (InfluxDB tidak tersedia)':'Simulasi lokal'}</p></div>
      <div className="segmented">
        <button aria-pressed={metric === 'voltage'} onClick={()=>setMetric('voltage')}>Tegangan</button>
        <button aria-pressed={metric === 'current'} onClick={()=>setMetric('current')}>Arus</button>
      </div>
    </div>
    {current ? <div className="chart-body">
      <div className="chart-current"><strong>{current[metric].toLocaleString('id-ID')} <small>{unit}</small></strong><span>{new Date(current.at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'})} WIB · {historicLabel}</span></div>
      <svg viewBox={`0 0 ${width} ${height}`} className="plot" role="img" aria-label={`Grafik ${metric === 'voltage' ? 'tegangan' : 'arus'} per jam`}>
        <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="var(--chart-fill)" stopOpacity=".34"/><stop offset="1" stopColor="var(--chart-fill)" stopOpacity=".06"/></linearGradient></defs>
        {[0,1,2,3,4].map(i => {
          const value = max-i*step
          return <g key={i}><line x1="42" x2={width-12} y1={y(value)} y2={y(value)} stroke="var(--chart-grid)" strokeDasharray={i === 4 ? undefined : '4 4'}/><text x="0" y={y(value)+4}>{value} {unit}</text></g>
        })}
        <path d={path+` L${x(readings.length-1)},${y(low)} L42,${y(low)} Z`} fill={`url(#${gradient})`}/>
        <path d={path} fill="none" stroke="var(--chart-line)" strokeWidth="2.6" strokeLinejoin="round"/>
        {points.map(([px,py],i)=><g key={readings[i].at+'-'+i}>
          {(i % 5 === 0 || i === points.length-1) && <text x={px} y={height-5} textAnchor={i===0?'start':i===points.length-1?'end':'middle'}>{new Date(readings[i].at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'}).replace('.',':')}</text>}
          {i === active && <circle cx={px} cy={py} r="4" fill="var(--chart-line)" stroke="white" strokeWidth="2"/>}
          <rect x={px-12} y="8" width="24" height={height-37} fill="transparent" onPointerEnter={()=>setSelected(i)} onPointerLeave={()=>setSelected(null)}/>
        </g>)}
      </svg>
    </div> : <div className="chart-body empty">Belum ada sampel telemetri untuk perangkat ini.</div>}
  </div>
}
