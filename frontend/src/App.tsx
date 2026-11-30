import { useEffect, useRef, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const API = (import.meta.env.VITE_API_BASE_URL ?? 'http://192.168.2.203:8000').replace(/\/$/, '')
const WS = import.meta.env.VITE_WS_URL ?? `${API.replace(/^http/, 'ws').replace(/\/$/, '')}/api/v1/ws`
type Device = {
  device_id: string; last_seen: string; control_mode: 'auto' | 'manual'; temperature_c: number | null
  relative_humidity_pct: number | null; grain_temperature_c: number | null
  grain_moisture_pct: number | null; moisture_estimate_out_of_range: boolean
  mq135_raw: number | null; mq7_raw: number | null; remaining_lifespan_days: number | null
  risk_level: string; risk_tier: number; safety_override: boolean
  inference_mode: string; model_input_in_range: boolean; fan_auto_override: boolean
  actuators: { fan: boolean; light: boolean; green_led: boolean; yellow_led: boolean; red_led: boolean; buzzer: boolean }
}
type ActuatorCommand = Device['actuators'] & { control_mode: 'auto' | 'manual' }
type Sample = { id: number; device_id: string; recorded_at: string; temperature_c: number | null; grain_moisture_pct: number | null; moisture_estimate_out_of_range: boolean; mq135_raw: number | null; mq7_raw: number | null; risk_score: number; risk_level: string; risk_tier: number; safety_override: boolean; inference_mode: string; remaining_lifespan_days: number | null; model_input_in_range: boolean }
type ModelInfo = { model: string; mode: string; model_load_error: string | null; evaluation: { held_out_mae_days: number; unseen_silo_r2: number; risk_tier_accuracy: number } | null }
type SocketMessage = {
  type: 'snapshot' | 'telemetry' | 'device_update' | 'command_ack' | 'error'
  devices?: Device[]; samples?: Sample[]; model_info?: ModelInfo
  device?: Device; sample?: Sample; detail?: string
}

function App() {
  const [devices, setDevices] = useState<Device[]>([])
  const [samples, setSamples] = useState<Sample[]>([])
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null)
  const [socketState, setSocketState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting')
  const [now, setNow] = useState(Date.now())
  const socketRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true
    let retryTimer: number | undefined
    let attempt = 0
    let openedAt = 0
    let socket: WebSocket | null = null

    const connect = () => {
      if (!active) return
      setSocketState(attempt === 0 ? 'connecting' : 'reconnecting')
      socket = new WebSocket(WS)
      socketRef.current = socket

      socket.onopen = () => {
        openedAt = Date.now()
        setSocketState('connected')
        setError('')
      }

      socket.onmessage = (event) => {
        try {
          const message: SocketMessage = JSON.parse(event.data)
          if (message.type === 'snapshot') {
            const nextDevices = message.devices ?? []
            setDevices(nextDevices)
            setSamples(message.samples ?? [])
            if (message.model_info) setModelInfo(message.model_info)
            setSelected((current) => current || nextDevices[0]?.device_id || '')
          } else if (message.type === 'telemetry' && message.device && message.sample) {
            setDevices((current) => upsertDevice(current, message.device!))
            setSamples((current) => [...current.filter((item) => item.id !== message.sample!.id), message.sample!].slice(-250))
          } else if (message.type === 'device_update' && message.device) {
            setDevices((current) => upsertDevice(current, message.device!))
          } else if (message.type === 'error') {
            setError(message.detail ?? 'WebSocket command failed')
          }
        } catch {
          setError('Received an invalid update from the GrainTwin server.')
        }
      }

      socket.onerror = () => socket?.close()
      socket.onclose = () => {
        if (!active) return
        socketRef.current = null
        if (openedAt && Date.now() - openedAt > 10000) attempt = 0
        attempt += 1
        setSocketState('reconnecting')
        setError('Live connection lost; reconnecting automatically.')
        const backoff = Math.min(1000 * (2 ** Math.min(attempt - 1, 5)), 30000)
        const jitter = Math.floor(Math.random() * 300)
        retryTimer = window.setTimeout(connect, backoff + jitter)
      }
    }

    connect()
    return () => {
      active = false
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      if (socket) {
        socket.onclose = null
        socket.close()
      }
      socketRef.current = null
    }
  }, [])

  const device = devices.find((item) => item.device_id === selected) ?? devices[0]
  const visibleSamples = samples.filter((sample) => !selected || sample.device_id === selected)
  const latest = visibleSamples[visibleSamples.length - 1]
  async function sendActuatorUpdate(deviceId: string, actuators: ActuatorCommand) {
    try {
      const response = await fetch(`${API}/api/v1/devices/${encodeURIComponent(deviceId)}/actuators`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(actuators),
      })
      if (!response.ok) {
        const detail = await response.text()
        throw new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
      }
      setError('')
    } catch (requestError) {
      const detail = requestError instanceof Error ? requestError.message : 'network error'
      setError(`Actuator update failed: ${detail}`)
    }
  }
  async function toggleActuator(name: keyof Device['actuators']) {
    if (!device) return
    const updated: ActuatorCommand = {
      ...device.actuators,
      control_mode: name === 'fan' ? device.control_mode : 'manual',
      [name]: !device.actuators[name],
    }
    await sendActuatorUpdate(device.device_id, updated)
  }
  async function setControlMode(mode: 'auto' | 'manual') {
    if (!device) return
    await sendActuatorUpdate(device.device_id, { ...device.actuators, control_mode: mode })
  }
  const online = device && now - new Date(device.last_seen).getTime() < 30000
  const risk = latest?.risk_level === 'critical' ? 'high' : latest?.risk_level === 'moderate' ? 'watch' : latest?.risk_level === 'low' ? 'normal' : 'unavailable'

  return <main className="shell">
    <aside className="rail"><div className="brand-mark">G<span>.</span></div><div className="rail-icon active">⌂</div><div className="rail-icon">◷</div><div className="rail-icon">⚙</div><div className="rail-bottom">GT</div></aside>
    <section className="content">
      <header className="topbar"><div><div className="eyebrow">GRAINTWIN / STORAGE SYSTEMS</div><h1>Grain intelligence</h1></div><div className="top-actions"><span className={`connection ${socketState === 'connected' && online ? 'online' : ''}`}><i />{socketState === 'connected' ? online ? 'Live telemetry' : 'Connected · waiting for device' : socketState === 'connecting' ? 'Connecting live stream' : 'Reconnecting...'}</span><div className="avatar">GT</div></div></header>
      {error && <div className="notice">{error}</div>}
      <div className="welcome"><div><div className="eyebrow light">LIVE FACILITY OVERVIEW</div><h2>Protect every harvest.</h2><p>Environmental conditions and response controls, in one view.</p></div><div className="grain-art"><span>✳</span></div></div>
      <div className="section-head"><div><div className="eyebrow">MONITORING</div><h2>Storage conditions</h2></div><select value={selected} onChange={(event) => setSelected(event.target.value)}><option value="">Select device</option>{devices.map((item) => <option key={item.device_id}>{item.device_id}</option>)}</select></div>
      <div className="metrics">
        <Metric label="Air temperature" value={device?.temperature_c} unit="°C" icon="◉" detail="SHT41" />
        <Metric label="Grain temperature" value={device?.grain_temperature_c} unit="°C" icon="◉" detail="DS18B20 probe" />
        <Metric label="Relative humidity" value={device?.relative_humidity_pct} unit="% RH" icon="⌁" detail="SHT41 measured" />
        <Metric label="Estimated grain EMC" value={device?.grain_moisture_pct} unit="% wb" icon="⌁" detail={device?.moisture_estimate_out_of_range ? "Out of range · safe 11% fallback" : "Modified Henderson · hard wheat"} />
        <Metric label="Air quality · MQ-135" value={device?.mq135_raw} unit="raw" icon="◌" detail="Uncalibrated ADC reading" />
        <Metric label="Carbon monoxide · MQ-7" value={device?.mq7_raw} unit="raw" icon="◌" detail="Uncalibrated ADC reading" />
      </div>
      <div className="lower-grid"><section className="panel chart-panel"><div className="panel-heading"><div><div className="eyebrow">RECENT READINGS</div><h3>Temperature trend</h3></div><span className="live-tag"><i /> LIVE STREAM</span></div><div className="chart">{visibleSamples.length ? <ResponsiveContainer width="100%" height="100%"><LineChart data={visibleSamples}><CartesianGrid stroke="#e9ebe5" vertical={false} /><XAxis dataKey="recorded_at" tickFormatter={(v) => new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} tickLine={false} axisLine={false} minTickGap={28} /><YAxis tickLine={false} axisLine={false} width={36} /><Tooltip labelFormatter={(v) => new Date(String(v)).toLocaleString()} /><Line dataKey="temperature_c" stroke="#315d3b" strokeWidth={2.5} dot={false} connectNulls /></LineChart></ResponsiveContainer> : <div className="empty">Telemetry will appear here when the ESP32 reports in.</div>}</div></section>
        <section className="panel risk-panel"><div className="panel-heading"><div><div className="eyebrow">HYBRID INFERENCE ENGINE</div><h3>Estimated storage life</h3></div><span className={`risk-pill ${risk}`}>{latest?.safety_override ? 'safety override' : latest?.moisture_estimate_out_of_range ? 'EMC fallback' : latest?.risk_level ?? 'waiting'}</span></div><div className="risk-score">{latest?.remaining_lifespan_days ?? '—'}<small> days</small></div><div className="risk-meter"><span className={risk} style={{ width: `${latest ? latest.risk_score * 100 : 0}%` }} /></div><p>{latest?.safety_override ? 'Hard safety rule overrides model inference: EMC >14% or air/grain temperature >30°C. Fan is forced on.' : latest?.moisture_estimate_out_of_range ? 'EMC was outside bounds or sensor input invalid; 11% safe default was used for the estimate.' : risk === 'high' ? 'Critical tier. Fan and alert are active.' : risk === 'watch' ? 'Moderate tier. Continue monitoring.' : 'Low tier from the configured inference engine.'}</p><div className="model-note">{modelInfo?.model ?? 'Loading risk engine'} · sample source: {latest?.inference_mode ?? modelInfo?.mode ?? 'starting'}</div></section></div>
      <section className="panel actuator-panel"><div className="panel-heading"><div><div className="eyebrow">DEVICE RESPONSE · {device?.control_mode === 'manual' ? 'MANUAL' : 'AUTOMATIC'}</div><h3>Actuators</h3></div><button className="mode-button" onClick={() => setControlMode(device?.control_mode === 'auto' ? 'manual' : 'auto')} disabled={!device}>Switch to {device?.control_mode === 'auto' ? 'manual' : 'automatic'}</button></div>{device?.fan_auto_override && <div className="fan-alert">Fan is forced on by the safety rule (EMC &gt;14% or air/grain temperature &gt;30°C).</div>}<div className="actuator-list">{([['fan','Ventilation fan','◉'],['light','Storage light','☼'],['green_led','Green indicator','●'],['yellow_led','Yellow indicator','●'],['red_led','Red indicator','●'],['buzzer','Buzzer','♫']] as const).map(([key,label,icon]) => <button key={key} className="actuator" onClick={() => toggleActuator(key)} disabled={!device || (key === 'fan' && device.fan_auto_override)}><span className={`act-icon ${key}`}>{icon}</span><span>{label}</span><span className={`switch ${device?.actuators[key] ? 'on' : ''}`}><i /></span></button>)}</div></section>
      <footer>GRAINTWIN · ESP32-S3 <span>Live WebSocket stream</span></footer>
    </section>
  </main>
}

function Metric({ label, value, unit, icon, detail }: { label: string; value: number | null | undefined; unit: string; icon: string; detail: string }) {
  return <article className="metric"><div className="metric-top"><span>{label}</span><i>{icon}</i></div><div className="metric-value">{value == null ? '—' : Number(value).toFixed(unit === 'raw' ? 0 : 1)}<small>{value == null ? '' : unit}</small></div><div className="metric-detail">{detail}</div></article>
}

function upsertDevice(current: Device[], incoming: Device): Device[] {
  const index = current.findIndex((item) => item.device_id === incoming.device_id)
  if (index < 0) return [...current, incoming]
  return current.map((item, itemIndex) => itemIndex === index ? incoming : item)
}

export default App
