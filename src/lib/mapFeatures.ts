/**
 * Spatial index of OCAD map features for control descriptions.
 *
 * Parses the .ocd file, keeps the features whose symbol has an IOF description
 * code, and indexes them in a uniform grid. Coordinates are in MapPoint space,
 * i.e. the same as control positions.
 */

import type { MapPoint } from '../types'
import { lookupIsom } from './isomToIof'
import type { IsomMapping } from './isomToIof'
import { distance } from './geometry'

export interface IndexedFeature {
  isom: number
  mapping: IsomMapping
  kind: 'point' | 'line' | 'area'
  /** Point: one ring of one point. Line: one ring. Area: outline, then holes. */
  rings: MapPoint[][]
}

export interface Suggestion {
  code: string
  distanceMm: number
  isom: number
  kind: 'point' | 'line' | 'area'
  background: boolean
}

export interface FeatureIndex {
  features: IndexedFeature[]
  /** Features within 2 mm on paper, best first, one per description code. */
  suggest: (pos: MapPoint) => Suggestion[]
}

const CELL_SIZE = 200 // 2 mm on paper; OCAD units are 1/100 mm
const RADIUS = 200

const cell = (v: number) => Math.floor(v / CELL_SIZE)
const cellKey = (cx: number, cy: number) => `${cx},${cy}`

function buildGrid(features: IndexedFeature[]): Map<string, IndexedFeature[]> {
  const grid = new Map<string, IndexedFeature[]>()
  for (const f of features) {
    // Every cell the outline's bounding box touches (holes are inside it).
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of f.rings[0]) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
    for (let cx = cell(minX); cx <= cell(maxX); cx++) {
      for (let cy = cell(minY); cy <= cell(maxY); cy++) {
        const k = cellKey(cx, cy)
        const bucket = grid.get(k)
        if (bucket) bucket.push(f)
        else grid.set(k, [f])
      }
    }
  }
  return grid
}

function pointToSegmentDist(p: MapPoint, a: MapPoint, b: MapPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return distance(p, a)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy })
}

/** Even-odd over all rings, so a point in a hole is outside. */
function insideArea(p: MapPoint, rings: MapPoint[][]): boolean {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j]
      if ((a.y > p.y) !== (b.y > p.y)
          && p.x < a.x + (p.y - a.y) / (b.y - a.y) * (b.x - a.x)) inside = !inside
    }
  }
  return inside
}

function featureDistance(p: MapPoint, f: IndexedFeature): number {
  if (f.kind === 'point') return distance(p, f.rings[0][0])
  if (f.kind === 'area' && insideArea(p, f.rings)) return 0
  let min = Infinity
  for (const ring of f.rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      min = Math.min(min, pointToSegmentDist(p, ring[i], ring[i + 1]))
    }
  }
  return min
}

export async function buildFeatureIndex(mapFileData: ArrayBuffer): Promise<FeatureIndex> {
  const { readOcad, ocadToGeoJson } = await import('ocad2geojson')
  // The global Buffer (polyfilled in main.tsx) is the one readOcad checks for.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ocadFile = await readOcad(globalThis.Buffer.from(mapFileData) as any) as any

  // Maps drawn with the older ISOM 2000 / ISSOM 2007 sets use the same numbers
  // for other things (526 is a building there, a cairn now). No suggestions
  // are better than wrong ones.
  const AREA_SYMBOL = 3
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oldSymbolSet = ocadFile.symbols.some((s: any) => s && Math.floor(s.symNum / 1000) === 526 && s.type === AREA_SYMBOL)

  const features: IndexedFeature[] = []
  if (!oldSymbolSet) {
    // The map is drawn as y → -y inside translate(0, minY + maxY) (see
    // ocad-to-svg.js), and control positions are in that space.
    const [, minY, , maxY] = ocadFile.getBounds() as number[]
    const toMapPoint = (c: number[]): MapPoint => ({ x: c[0], y: minY + maxY - c[1] })

    const add = (sym: number, kind: IndexedFeature['kind'], rings: number[][][]) => {
      const mapping = lookupIsom(sym, kind)
      if (!mapping || !rings[0]?.length) return
      features.push({ isom: Math.floor(sym / 1000), mapping, kind, rings: rings.map(r => r.map(toMapPoint)) })
    }

    const gj = ocadToGeoJson(ocadFile, { applyCrs: false, generateSymbolElements: false, exportHidden: false })
    for (const { properties: { sym }, geometry: g } of gj.features) {
      if (g.type === 'Point') add(sym, 'point', [[g.coordinates]])
      else if (g.type === 'LineString') add(sym, 'line', [g.coordinates])
      else if (g.type === 'MultiLineString') for (const line of g.coordinates) add(sym, 'line', [line])
      else if (g.type === 'Polygon') add(sym, 'area', g.coordinates)
      else if (g.type === 'MultiPolygon') for (const poly of g.coordinates) add(sym, 'area', poly)
    }
  }

  const grid = buildGrid(features)

  function suggest(pos: MapPoint): Suggestion[] {
    const nearby = new Set<IndexedFeature>()
    for (let cx = cell(pos.x - RADIUS); cx <= cell(pos.x + RADIUS); cx++) {
      for (let cy = cell(pos.y - RADIUS); cy <= cell(pos.y + RADIUS); cy++) {
        for (const f of grid.get(cellKey(cx, cy)) ?? []) nearby.add(f)
      }
    }

    const found: Suggestion[] = []
    for (const f of nearby) {
      const dist = featureDistance(pos, f)
      if (dist > RADIUS) continue
      found.push({ code: f.mapping.code, distanceMm: dist / 100, isom: f.isom, kind: f.kind, background: !!f.mapping.background })
    }
    found.sort((a, b) => Number(a.background) - Number(b.background) || a.distanceMm - b.distanceMm)

    const seen = new Set<string>()
    return found.filter(s => !seen.has(s.code) && seen.add(s.code))
  }

  return { features, suggest }
}

/**
 * The suggestion that is safe to fill in unasked, if any: the control is on a
 * feature, and nothing else nearby could be meant instead.
 */
export function clearMatch(suggestions: Suggestion[]): Suggestion | undefined {
  const real = suggestions.filter(s => !s.background)
  // A control placed on a tree or boulder is about that, whatever line or
  // building edge passes close by.
  const points = real.filter(s => s.kind === 'point')
  const isClear = (list: Suggestion[], within: number) =>
    list[0]?.distanceMm <= within && !(list[1]?.distanceMm < list[0].distanceMm + 0.5)
  if (isClear(points, 0.3)) return points[0]
  if (isClear(real, 0.25)) return real[0]
  return undefined
}
