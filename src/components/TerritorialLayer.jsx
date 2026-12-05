import { useEffect, useMemo, useRef, useState } from 'react'
import { GeoJSON, WMSTileLayer } from 'react-leaflet'

const TILE_TIMEOUT_MS = 12000
const PRIORITY_FILES = ['caatinga', 'cerrado-pantanal', 'mata-atlantica', 'amazonia', 'zona-costeira']
const LOCAL_LAYERS = {
  embargos: { files: ['embargos'], label: 'Base local · ICMBio' },
  'uc-federal': { files: ['uc-federal'], label: 'Base local · 18/11/2026' },
  'reservas-brasil': { files: ['reservas-brasil'], label: 'Base local · 08/2025' },
  'prioridades-nordeste': { files: PRIORITY_FILES, label: 'Base local · 2ª atualização' },
  ...Object.fromEntries(PRIORITY_FILES.map((key) => [key, { files: [key], label: 'Base local · 2ª atualização' }])),
}

async function loadLocalLayer(file, signal) {
  const url = `${import.meta.env.BASE_URL}analise-territorial/${file}.geojson.gzip`
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`Base territorial indisponível: ${file}`)

  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
  if (data.type !== 'FeatureCollection' || !data.features?.length) {
    throw new Error(`Base territorial inválida: ${file}`)
  }

  return data.features
}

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
  const [useLocal, setUseLocal] = useState(false)
  const [localData, setLocalData] = useState(null)
  const tileCycle = useRef({ loaded: false, timeout: null })
  const fallback = LOCAL_LAYERS[layer.key]

  const eventHandlers = useMemo(() => ({
    loading() {
      const cycle = tileCycle.current
      cycle.loaded = false
      window.clearTimeout(cycle.timeout)
      cycle.timeout = window.setTimeout(() => setUseLocal(true), TILE_TIMEOUT_MS)
    },
    tileload() {
      const cycle = tileCycle.current
      if (cycle.loaded) return
      cycle.loaded = true
      window.clearTimeout(cycle.timeout)
      onStatusChange(layer.key, { mode: 'online' })
    },
    load() {
      const cycle = tileCycle.current
      window.clearTimeout(cycle.timeout)
      if (!cycle.loaded) setUseLocal(true)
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
    if (!fallback) {
      onStatusChange(layer.key, { mode: 'error', label: 'Camada indisponível' })
      return undefined
    }

    const controller = new AbortController()
    onStatusChange(layer.key, { mode: 'loading', label: 'Carregando base local…' })

    Promise.all(fallback.files.map((file) => loadLocalLayer(file, controller.signal)))
      .then((features) => {
        if (controller.signal.aborted) return
        setLocalData({ type: 'FeatureCollection', features: features.flat() })
        onStatusChange(layer.key, { mode: 'local', label: fallback.label })
      })
      .catch(() => {
        if (controller.signal.aborted) return
        onStatusChange(layer.key, { mode: 'error', label: 'Base local indisponível' })
      })

    return () => controller.abort()
  }, [fallback, layer.key, onStatusChange, useLocal])

  if (useLocal) {
    if (!localData) return null

    return (
      <GeoJSON
        data={localData}
        pane="icmbio-wms"
        renderer={renderer}
        bubblingMouseEvents={false}
        style={(feature) => getLocalStyle(feature, layer)}
        onEachFeature={(feature, path) => path.bindPopup(
          () => getPopupMarkup({ ...layer, sourceLabel: fallback.label }, { features: [feature] }),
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
