import { useEffect, useMemo, useRef, useState } from 'react'
import { GeoJSON, useMap, WMSTileLayer } from 'react-leaflet'

const TILE_TIMEOUT_MS = 7000
const PRIORITY_FILES = ['caatinga', 'cerrado-pantanal', 'mata-atlantica', 'amazonia', 'zona-costeira']
const LOCAL_LAYERS = {
  embargos: { files: ['embargos'], label: 'Base local · ICMBio' },
  'uc-federal': { files: ['uc-federal'], label: 'Base local · 18/11/2026' },
  'reservas-brasil': { files: ['reservas-brasil'], label: 'Base local · CNUC/MMA' },
  'prioridades-nordeste': { files: PRIORITY_FILES, label: 'Base local · 2ª atualização' },
  ...Object.fromEntries(PRIORITY_FILES.map((key) => [key, { files: [key], label: 'Base local · 2ª atualização' }])),
}

let localWorker
let nextRequestId = 0

function getLocalStyle(feature, layer) {
  const { grupo = '', categoria = '', prioridade = '' } = feature.properties || {}
  const group = grupo.toLowerCase()
  let index = 0

  if (layer.key === 'reservas-brasil' && /rppn|reserva particular/i.test(categoria)) index = 2
  else if (group.includes('sustent')) index = 1
  else if (/extremamente/i.test(prioridade)) index = 2
  else if (/muito/i.test(prioridade)) index = 1

  const swatch = layer.legend[index] || layer.legend[0]
  return { color: swatch.borderColor, fillColor: swatch.color, fillOpacity: layer.opacity * 0.65, weight: 1 }
}

export default function TerritorialLayer({ layer, url, renderer, onStatusChange, getPopupMarkup, popupOptions }) {
  const map = useMap()
  const local = LOCAL_LAYERS[layer.key]
  const [localFailed, setLocalFailed] = useState(false)
  const [localResult, setLocalResult] = useState(null)
  const tileCycle = useRef({ loaded: false, online: false, timeout: null })
  const useLocal = local && !localFailed

  const eventHandlers = useMemo(() => ({
    loading() {
      const cycle = tileCycle.current
      cycle.loaded = false
      window.clearTimeout(cycle.timeout)
      if (!cycle.online) {
        onStatusChange(layer.key, { mode: 'loading', label: 'Consultando serviço público…' })
      }
      cycle.timeout = window.setTimeout(() => {
        cycle.online = false
        onStatusChange(layer.key, { mode: 'error', label: 'Serviço público demorando a responder' })
      }, TILE_TIMEOUT_MS)
    },
    tileload() {
      const cycle = tileCycle.current
      if (cycle.loaded) return
      cycle.loaded = true
      cycle.online = true
      window.clearTimeout(cycle.timeout)
      onStatusChange(layer.key, { mode: 'online' })
    },
    load() {
      const cycle = tileCycle.current
      window.clearTimeout(cycle.timeout)
      if (!cycle.loaded) {
        cycle.online = false
        onStatusChange(layer.key, { mode: 'error', label: 'Serviço público indisponível' })
      }
    },
  }), [layer.key, onStatusChange])

  useEffect(() => {
    const cycle = tileCycle.current
    return () => {
      window.clearTimeout(cycle.timeout)
      onStatusChange(layer.key, null)
    }
  }, [layer.key, onStatusChange])

  useEffect(() => {
    if (!useLocal) return undefined
    let worker
    try {
      localWorker ??= new Worker(new URL('../services/territorialLayerWorker.js', import.meta.url), { type: 'module' })
      worker = localWorker
    } catch {
      setLocalFailed(true)
      return undefined
    }

    onStatusChange(layer.key, { mode: 'loading', label: 'Carregando base local…' })
    let requestedBounds
    let requestedZoom
    let requestId

    const updateViewport = () => {
      const viewport = map.getBounds()
      const zoom = map.getZoom()
      if (requestedZoom === zoom && requestedBounds?.contains(viewport)) return
      requestedBounds = viewport.pad(0.25)
      requestedZoom = zoom
      requestId = ++nextRequestId
      worker.postMessage({
        id: requestId,
        files: local.files,
        bounds: [requestedBounds.getWest(), requestedBounds.getSouth(), requestedBounds.getEast(), requestedBounds.getNorth()],
      })
    }

    const handleMessage = ({ data }) => {
      if (data.id !== requestId) return
      if (data.error) {
        setLocalFailed(true)
        return
      }

      setLocalResult((current) => current?.selection === data.selection ? current : data)
      onStatusChange(layer.key, { mode: 'local', label: local.label })
    }

    const handleWorkerError = () => {
      if (localWorker === worker) {
        worker.terminate()
        localWorker = undefined
      }
      setLocalFailed(true)
    }

    worker.addEventListener('message', handleMessage)
    worker.addEventListener('error', handleWorkerError)
    map.on('moveend', updateViewport)
    updateViewport()

    return () => {
      map.off('moveend', updateViewport)
      worker.removeEventListener('message', handleMessage)
      worker.removeEventListener('error', handleWorkerError)
    }
  }, [layer.key, local, map, onStatusChange, useLocal])

  if (useLocal) {
    if (!localResult) return null

    return (
      <GeoJSON
        key={localResult.id}
        data={localResult.data}
        pane="icmbio-wms"
        renderer={renderer}
        bubblingMouseEvents={false}
        style={(feature) => getLocalStyle(feature, layer)}
        onEachFeature={(feature, path) => path.bindPopup(
          () => getPopupMarkup({ ...layer, sourceLabel: local.label }, { features: [feature] }),
          popupOptions
        )}
      />
    )
  }

  return (
    <WMSTileLayer
      url={url}
      layers={layer.layers}
      styles={layer.styles || ''}
      format="image/png"
      transparent
      version={layer.version || '1.3.0'}
      crs={layer.crs}
      opacity={layer.opacity}
      className="icmbio-wms-tiles"
      pane="icmbio-wms"
      maxZoom={20}
      attribution={layer.attribution || 'ICMBio / INDE'}
      eventHandlers={eventHandlers}
    />
  )
}
