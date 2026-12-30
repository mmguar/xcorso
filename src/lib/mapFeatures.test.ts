import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'fs'
import JSZip from 'jszip'
import { buildFeatureIndex, clearMatch } from './mapFeatures'
import type { FeatureIndex, Suggestion } from './mapFeatures'
import { lookupIsom, usesOldSymbolSet } from './isomToIof'
import { getSymbol } from './iofSymbols'
import type { Project } from '../types'

describe('lookupIsom', () => {
  it('every mapped code is a column D symbol', () => {
    for (let sym = 100000; sym < 800000; sym += 100) {
      for (const kind of ['point', 'line', 'area'] as const) {
        for (const oldSet of [false, true]) {
          const code = lookupIsom(sym, kind, oldSet)?.code
          if (code) expect(getSymbol(code)?.column, `${sym} → ${code}`).toBe('D')
        }
      }
    }
  })

  it.each([
    [204000, 'point', 'Boulder'],
    [417000, 'point', 'Standard Tree'],
    [516001, 'line', 'Fence'],
    [515000, 'line', 'Stone wall'],
    [521001, 'area', 'Building'],
    [532000, 'line', 'Stairway'],
    [512200, 'line', 'Tunnel'],
    [512200, 'point', 'Bridge'],
    [522100, 'area', 'Building pass-through'],
    [203001, 'point', 'Cave'],
    [410002, 'line', 'Linear thicket'],
    [403000, 'area', 'Open land'],
  ] as const)('%i (%s) is %s', (sym, kind, name) => {
    expect(getSymbol(lookupIsom(sym, kind)!.code)?.name).toBe(name)
  })

  it.each([
    [601001, 'line'],  // magnetic north
    [101000, 'line'],  // contour
    [501100, 'line'],  // step or edge of paved area
    [210001, 'point'], // single dot of stony ground
  ] as const)('%i is not a control feature', (sym, kind) => {
    expect(lookupIsom(sym, kind)).toBeUndefined()
  })
})

describe('older symbol sets', () => {
  it.each([
    [206000, 'point', 'Boulder'],
    [418000, 'point', 'Standard Tree'],
    [521000, 'line', 'Stone wall'],
    [522000, 'line', 'Fence'],
    [526000, 'area', 'Building'],
    [526200, 'area', 'Building pass-through'],
    [537000, 'point', 'Boundary stone, Cairn'],
    [305000, 'line', 'River, stream'],
  ] as const)('%i (%s) is %s', (sym, kind, name) => {
    expect(getSymbol(lookupIsom(sym, kind, true)!.code)?.name).toBe(name)
  })

  it('are told apart by what the numbers are used for', () => {
    const [POINT, LINE, AREA] = [1, 2, 3]
    expect(usesOldSymbolSet([{ symNum: 521000, type: LINE }, { symNum: 526000, type: AREA }])).toBe(true)
    expect(usesOldSymbolSet([{ symNum: 206000, type: POINT }])).toBe(true)
    expect(usesOldSymbolSet([{ symNum: 521000, type: AREA }, { symNum: 526000, type: POINT }])).toBe(false)
    // A current map with a leftover or custom 526 area is still current.
    expect(usesOldSymbolSet([{ symNum: 521000, type: AREA }, { symNum: 526001, type: AREA }])).toBe(false)
    expect(usesOldSymbolSet([])).toBe(false)
  })
})

describe('clearMatch', () => {
  const s = (code: string, distanceMm: number, kind: Suggestion['kind'] = 'line', background = false): Suggestion =>
    ({ code, distanceMm, kind, background, isom: 0 })

  it('needs the control to be on the feature', () => {
    expect(clearMatch([])).toBeUndefined()
    expect(clearMatch([s('2.4', 0.1, 'point')])?.code).toBe('2.4')
    expect(clearMatch([s('2.4', 0.6, 'point')])).toBeUndefined()
  })
  it('does not choose between two features', () => {
    expect(clearMatch([s('5.8', 0.1), s('5.9', 0.2)])).toBeUndefined()
    expect(clearMatch([s('5.8', 0.1), s('5.9', 1.2)])?.code).toBe('5.8')
  })
  it('prefers a point feature over lines passing by', () => {
    expect(clearMatch([s('5.9', 0.05), s('4.9', 0.1, 'point')])?.code).toBe('4.9')
  })
  it('ignores ground cover', () => {
    expect(clearMatch([s('4.1', 0, 'area', true)])).toBeUndefined()
    expect(clearMatch([s('2.4', 0.1, 'point'), s('4.1', 0, 'area', true)])?.code).toBe('2.4')
  })
})

// A real event, with descriptions chosen by its planner.
describe('against a planned event', () => {
  let project: Project
  let index: FeatureIndex

  beforeAll(async () => {
    const zip = await JSZip.loadAsync(readFileSync('tests/DVC_-_Summer_Series_2_changes.oco'))
    project = JSON.parse(await zip.file('project.json')!.async('string'))
    index = await buildFeatureIndex(await zip.file(/\.ocd$/)[0].async('arraybuffer'))
  })

  it('finds the tree at (nearly) every control described as a tree', () => {
    const trees = project.controls.filter(c => c.description?.feature === '4.9')
    const found = trees.filter(c => index.suggest(c.position).some(s => s.code === '4.9' && s.distanceMm < 0.3))
    expect(trees.length).toBeGreaterThan(10)
    // Control 55 has no tree on this version of the map.
    expect(trees.length - found.length).toBeLessThanOrEqual(1)
  })

  it('fills in what the planner chose, or nothing', () => {
    let right = 0, wrong = 0
    for (const c of project.controls) {
      if (!c.description?.feature) continue
      const match = clearMatch(index.suggest(c.position))
      if (match) { if (match.code === c.description.feature) right++; else wrong++ }
    }
    expect(right).toBeGreaterThanOrEqual(16)
    expect(wrong).toBeLessThanOrEqual(2)
  })

  it('treats a hole in an area as outside it', () => {
    const inRing = (p: { x: number; y: number }, r: { x: number; y: number }[]) =>
      r.reduce((odd, a, i) => {
        const b = r[(i + r.length - 1) % r.length]
        return (a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) / (b.y - a.y) * (b.x - a.x) ? !odd : odd
      }, false)
    let checked = 0
    for (const f of index.features.filter(f => f.kind === 'area' && f.rings.length > 1)) {
      const hole = f.rings[1]
      const mid = { x: hole.reduce((t, p) => t + p.x, 0) / hole.length, y: hole.reduce((t, p) => t + p.y, 0) / hole.length }
      const others = index.features.filter(o => o !== f && o.mapping.code === f.mapping.code && o.kind === 'area')
      if (!inRing(mid, hole) || others.some(o => inRing(mid, o.rings[0]))) continue
      const s = index.suggest(mid).find(s => s.code === f.mapping.code)
      if (s) expect(s.distanceMm).toBeGreaterThan(0)
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('suggests nothing far from the map', () => {
    expect(index.suggest({ x: 999999, y: 999999 })).toEqual([])
  })
})
