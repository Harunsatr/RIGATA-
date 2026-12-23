'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command, Snapshot } from '@rigata/shared'
import { ApiError, api, db, enqueueOffline, entries, offlineUsage, pruneSnapshots, saveOffline, type Entry } from './local'
import { OFFLINE_BYTES, retainedUntil, SHELL_BYTES, SHELL_MS, validOffline } from './retention'

function scheduleRetry(entry: Entry, message: string) {
  const attempts = entry.attempts+1
  return db.queue.update(entry.key,{
    attempts, next:Date.now()+Math.min(120_000,2000*2**attempts), message,
    status:attempts >= 6 ? 'failed' : 'pending',
  })
}

export function useRegistry() {
  const [snapshot,setSnapshot] = useState<Snapshot>()
  const [queue,setQueue] = useState<Entry[]>([])
  const [online,setOnline] = useState(true)
  const [working,setWorking] = useState(false)
  const [message,setMessage] = useState('')
  const [storage,setStorage] = useState({used:0,pendingBytes:0,limit:OFFLINE_BYTES})
  const [install,setInstall] = useState<(Event & { prompt(): Promise<void> })>()
  const profile = useRef('')
  const busy = useRef(false)
  const current = useRef<Snapshot | undefined>(undefined)

  const showSnapshot = useCallback((value?: Snapshot) => {
    current.current = value
    setSnapshot(value)
  },[])

  const refreshStorage = useCallback(async () => {
    setStorage(await offlineUsage())
  },[])

  const save = useCallback(async (value: Snapshot) => {
    showSnapshot(value)
    await saveOffline(value).then(refreshStorage).catch(()=>setMessage('Snapshot terbaru tidak dapat disimpan offline.'))
  },[refreshStorage,showSnapshot])

  const lockExpired = useCallback(() => {
    if (current.current && retainedUntil(current.current)<=Date.now()) {
      showSnapshot(undefined)
      setQueue([])
      setMessage('Akses offline kedaluwarsa. Sambungkan kembali untuk memverifikasi sesi. Antrean tetap tersimpan.')
    }
  },[showSnapshot])

  const sync = useCallback(async (manual = false) => {
    const id = profile.current
    if (!id || busy.current) return
    if (!navigator.onLine) {
      setOnline(false)
      lockExpired()
      if (manual) setMessage('Browser sedang offline. Perubahan tetap tersimpan di antrean.')
      return
    }
    busy.current = true
    let attempted = false
    if (manual) setWorking(true)
    try {
      let latest = await api<Snapshot>('snapshot')
      if (latest.user.id !== id) throw new ApiError(401,'Sesi telah berganti. Masuk kembali untuk menyinkronkan.')
      setOnline(true)
      const pending = await entries(id)
      for (const entry of pending) {
        if (entry.status !== 'pending' || (!manual && entry.next > Date.now())) continue
        attempted = true
        try {
          await api('sync',id,{ key:entry.key,command:entry.command,generation:entry.generation })
          // Keep the receipt-backed queue entry until the canonical snapshot is durably cached.
          latest = await api<Snapshot>('snapshot')
          if (latest.user.id !== id) throw new ApiError(401,'Sesi telah berganti.')
          await saveOffline(latest,entry.key)
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Sinkronisasi terputus.'
          if (error instanceof ApiError && error.status === 409) {
            await db.queue.update(entry.key,{ status:'conflict',message })
          } else if (error instanceof ApiError && [400,403,404].includes(error.status)) {
            await db.queue.update(entry.key,{ status:'failed',message })
          } else if (!(error instanceof ApiError) || error.status !== 401) {
            await scheduleRetry(entry,message)
            throw error
          } else {
            throw error
          }
        }
      }
      await save(latest)
      if (manual) setMessage('Sinkronisasi diperiksa.')
    } catch (error) {
      const unavailable = !(error instanceof ApiError) || error.status >= 500
      setOnline(!unavailable)
      if (unavailable) lockExpired()
      if (manual || !unavailable) setMessage(error instanceof Error ? error.message : 'API tidak tersedia.')
      if (unavailable && !attempted) {
        const pending = await entries(id)
        const first = pending.find(entry => entry.status === 'pending' && (manual || entry.next <= Date.now()))
        if (first) await scheduleRetry(first,'API tidak dapat dijangkau.')
      }
      if (error instanceof ApiError && error.status === 401) {
        await db.snapshots.delete(id)
        showSnapshot(undefined)
        localStorage.removeItem('rigata-profile')
        profile.current = ''
      }
    } finally {
      try {
        setQueue(profile.current===id && current.current ? await entries(id) : [])
        await refreshStorage()
      } catch {
        setMessage('Antrean lokal tidak dapat dibaca.')
      } finally {
        busy.current = false
        if (manual) setWorking(false)
      }
    }
  },[lockExpired,refreshStorage,save,showSnapshot])

  const switchProfile = useCallback(async (email: string, password: string) => {
    if (busy.current) return false
    busy.current = true
    setWorking(true)
    try {
      const data = await api<Snapshot>('session',undefined,{email,password})
      const id = data.user.id
      localStorage.setItem('rigata-profile',id)
      profile.current = id
      await save(data)
      setQueue(await entries(id))
      setOnline(true)
      setMessage('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Profil tidak bisa dibuka.')
      return false
    } finally {
      busy.current = false
      setWorking(false)
    }
    void sync()
    return true
  },[save,sync])

  const logout = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setWorking(true)
    try {
      await api('logout',undefined,{})
      localStorage.removeItem('rigata-profile')
      profile.current = ''
      showSnapshot(undefined)
      setQueue([])
      await db.snapshots.clear()
      window.location.hash = 'dashboard'
      await refreshStorage()
      setMessage('Sesi ditutup. Antrean yang belum tersinkron tetap tersimpan.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Keluar membutuhkan koneksi.')
    } finally {
      busy.current = false
      setWorking(false)
    }
  },[refreshStorage,showSnapshot])

  useEffect(() => {
    let cancelled = false
    async function initialize() {
      const id = localStorage.getItem('rigata-profile') ?? ''
      profile.current = id
      setOnline(navigator.onLine)
      await pruneSnapshots()
      await refreshStorage()
      if (!id) return
      const cached = await db.snapshots.get(id)
      if (cancelled) return
      if (cached && await validOffline(cached.value,id) && !cancelled) {
        showSnapshot(cached.value)
        setQueue(await entries(id))
      }
      if (!cancelled) void sync()
    }
    void initialize().catch(() => setMessage('Penyimpanan offline tidak tersedia di browser ini.'))
    const reconnect = () => void sync()
    const disconnect = () => { setOnline(false);lockExpired() }
    const profileChanged = (event: StorageEvent) => {
      if (event.key === 'rigata-profile' && (event.newValue ?? '') !== profile.current) window.location.reload()
    }
    const offerInstall = (event: Event) => {
      event.preventDefault()
      setInstall(event as Event & { prompt(): Promise<void> })
    }
    const installed = () => setInstall(undefined)
    const timer = window.setInterval(reconnect,5000)
    const cleanup = window.setInterval(()=>{
      if (!navigator.onLine) lockExpired()
      void pruneSnapshots().then(refreshStorage).catch(()=>undefined)
    },15000)
    window.addEventListener('online',reconnect)
    window.addEventListener('offline',disconnect)
    window.addEventListener('storage',profileChanged)
    window.addEventListener('beforeinstallprompt',offerInstall)
    window.addEventListener('appinstalled',installed)
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js?ttl='+SHELL_MS+'&bytes='+SHELL_BYTES).catch(() => setMessage('Cache aplikasi belum siap. Muat ulang saat online.'))
    }
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.clearInterval(cleanup)
      window.removeEventListener('online',reconnect)
      window.removeEventListener('offline',disconnect)
      window.removeEventListener('storage',profileChanged)
      window.removeEventListener('beforeinstallprompt',offerInstall)
      window.removeEventListener('appinstalled',installed)
    }
  },[lockExpired,refreshStorage,showSnapshot,sync])

  async function enqueue(command: Command) {
    const id = profile.current
    if (!snapshot || snapshot.user.id !== id) throw new Error('Muat data profil sebelum menyimpan perubahan.')
    if ((!online || !navigator.onLine) && !await validOffline(snapshot,id)) throw new Error('Sesi offline kedaluwarsa.')
    if (snapshot.user.role==='viewer' || (['user','location'].includes(command.type) && snapshot.user.role!=='admin')) {
      throw new Error('Profil tidak berhak menyimpan perubahan ini.')
    }
    await enqueueOffline({ key:crypto.randomUUID(),profile:id,command,generation:snapshot.generation,attempts:0,next:0,created:Date.now(),status:'pending' })
    setQueue(await entries(id))
    await refreshStorage()
    void sync()
  }

  async function resolve(entry: Entry, retry: boolean) {
    if (entry.status === 'pending' || busy.current) return
    if (retry) await db.queue.update(entry.key,{ status:'pending',attempts:0,next:0,message:undefined })
    else await db.queue.delete(entry.key)
    setQueue(await entries(profile.current))
    await refreshStorage()
    if (retry) void sync(true)
  }

  return { snapshot,queue,online,working,message,setMessage,install,switchProfile,logout,sync,enqueue,resolve,storage }
}
