import * as L from 'leaflet'

import type { HeatLatLng, HeatLayerOptions } from './mapDisplay'

export interface HeatLayerLike extends L.Layer {
  setLatLngs(latlngs: HeatLatLng[]): HeatLayerLike
}

export type HeatLayerFactory = (
  latlngs: HeatLatLng[],
  options: HeatLayerOptions,
) => HeatLayerLike

let heatPluginPromise: Promise<HeatLayerFactory> | null = null

function getGlobalLeaflet(): Record<string, unknown> | undefined {
  return (window as unknown as { L?: Record<string, unknown> }).L
}

function getHeatLayerFactory(): HeatLayerFactory | null {
  const leaflet = getGlobalLeaflet()
  if (leaflet && typeof leaflet.heatLayer === 'function') {
    return (leaflet.heatLayer as HeatLayerFactory).bind(leaflet)
  }
  return null
}

/**
 * leaflet.heat is a browser plugin that registers L.HeatLayer on window.L.
 * The imported Leaflet namespace may be a read-only ES module namespace, so
 * expose a mutable copy as window.L before loading the plugin, then return the
 * plugin's heatLayer factory from that global.
 */
export function ensureHeatPlugin(): Promise<HeatLayerFactory> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('The map requires a browser window.'))
  }
  const existing = getHeatLayerFactory()
  if (existing) {
    return Promise.resolve(existing)
  }
  if (!heatPluginPromise) {
    ;(window as unknown as { L?: Record<string, unknown> }).L = { ...L }
    heatPluginPromise = import('leaflet.heat')
      .then(() => {
        const factory = getHeatLayerFactory()
        if (!factory) {
          throw new Error('The leaflet.heat plugin did not initialize.')
        }
        return factory
      })
      .catch((error: unknown) => {
        // Allow a later mount to retry if loading the optional plugin chunk
        // failed, for example after a transient network error.
        heatPluginPromise = null
        throw error
      })
  }
  return heatPluginPromise
}
