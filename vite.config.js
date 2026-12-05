import { readFileSync } from 'node:fs'
import { Agent } from 'node:https'
import { rootCertificates } from 'node:tls'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

const icmbioProxy = {
  target: 'https://geoservicos.inde.gov.br',
  changeOrigin: true,
  secure: true,
  rewrite: (path) => path.replace(/^\/icmbio-wms/, '/geoserver/ICMBio/ows'),
}

const mmaProxy = {
  target: 'https://geoservicos.inde.gov.br',
  changeOrigin: true,
  secure: true,
  rewrite: (path) => path.replace(/^\/mma-wfs/, '/geoserver/MMA/wfs'),
}

const mmaWmsProxy = {
  target: 'https://geoservicos.inde.gov.br',
  changeOrigin: true,
  secure: true,
  rewrite: (path) => path.replace(/^\/mma-wms/, '/geoserver/MMA/ows'),
}

const ibgeProxy = {
  target: 'https://geoservicos.ibge.gov.br',
  changeOrigin: true,
  secure: true,
  rewrite: (path) => path.replace(/^\/ibge-wms/, '/geoserverIBGE/ows'),
}

const funaiProxy = {
  target: 'https://geoserver.funai.gov.br',
  changeOrigin: true,
  secure: true,
  // O GeoServer da FUNAI não envia a CA intermediária na cadeia TLS.
  agent: new Agent({
    ca: [...rootCertificates, readFileSync(new URL('./certs/sectigo-ov-r36.pem', import.meta.url))],
  }),
  rewrite: (path) => path.replace(/^\/funai-wms/, '/geoserver/Funai/wms'),
}

const carPublicApiProxy = {
  target: 'https://consulta.car.gov.br',
  changeOrigin: true,
  secure: true,
  rewrite: (path) => path.replace(/^\/car-public-api/, '/api'),
}

const carPublicWfsProxy = {
  target: 'https://consulta.car.gov.br',
  changeOrigin: true,
  secure: true,
  rewrite: (path) => path.replace(/^\/car-public-wfs/, '/geoserver/consulta_publica/ows'),
}

export default defineConfig({
  plugins: [tailwindcss(), react()],
  server: {
    proxy: {
      '/icmbio-wms': icmbioProxy,
      '/mma-wfs': mmaProxy,
      '/mma-wms': mmaWmsProxy,
      '/ibge-wms': ibgeProxy,
      '/funai-wms': funaiProxy,
      '/car-public-api': carPublicApiProxy,
      '/car-public-wfs': carPublicWfsProxy,
    },
  },
  preview: {
    proxy: {
      '/icmbio-wms': icmbioProxy,
      '/mma-wfs': mmaProxy,
      '/mma-wms': mmaWmsProxy,
      '/ibge-wms': ibgeProxy,
      '/funai-wms': funaiProxy,
      '/car-public-api': carPublicApiProxy,
      '/car-public-wfs': carPublicWfsProxy,
    },
  },
})
