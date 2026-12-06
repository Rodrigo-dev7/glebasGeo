const datasets = new Map()

function getFeatureBounds(geometry) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]

  function visit(coordinates) {
    if (!Array.isArray(coordinates) || !coordinates.length) return
    if (typeof coordinates[0] !== 'number') {
      coordinates.forEach(visit)
      return
    }

    const [lon, lat] = coordinates
    bounds[0] = Math.min(bounds[0], lon)
    bounds[1] = Math.min(bounds[1], lat)
    bounds[2] = Math.max(bounds[2], lon)
    bounds[3] = Math.max(bounds[3], lat)
  }

  visit(geometry?.coordinates)
  return bounds
}

async function loadDataset(file) {
  const url = `${import.meta.env.BASE_URL}analise-territorial/${file}.geojson.gzip`
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!response.ok || !response.body) throw new Error(`Base territorial indisponível: ${file}`)

  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
  if (data.type !== 'FeatureCollection' || !data.features?.length) {
    throw new Error(`Base territorial inválida: ${file}`)
  }

  return data.features.map((feature) => ({ feature, bounds: getFeatureBounds(feature.geometry) }))
}

function getDataset(file) {
  if (!datasets.has(file)) {
    datasets.set(file, loadDataset(file).catch((error) => {
      datasets.delete(file)
      throw error
    }))
  }
  return datasets.get(file)
}

function intersects([west, south, east, north], [viewWest, viewSouth, viewEast, viewNorth]) {
  return west <= viewEast && east >= viewWest && south <= viewNorth && north >= viewSouth
}

self.onmessage = ({ data: { id, files, bounds } }) => {
  Promise.all(files.map(getDataset))
    .then((results) => {
      const indices = []
      const features = []
      let offset = 0

      for (const dataset of results) {
        dataset.forEach((entry, index) => {
          if (!intersects(entry.bounds, bounds)) return
          indices.push(offset + index)
          features.push(entry.feature)
        })
        offset += dataset.length
      }

      self.postMessage({ id, data: { type: 'FeatureCollection', features }, selection: indices.join(',') })
    })
    .catch(() => self.postMessage({ id, error: true }))
}
