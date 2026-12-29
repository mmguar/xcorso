import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'fs'

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).window = globalThis
})

import { useStore } from './index'
import { clearMatch } from '../lib/mapFeatures'
import type { MapPoint, Project } from '../types'

const store = () => useStore.getState()
const BOULDER = '2.4', TREE = '4.9'

function mapData(): ArrayBuffer {
  const b = readFileSync('tests/diablo_valley_college_2025.ocd')
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

function makeProject(): Project {
  const now = '2026-01-01T00:00:00.000Z'
  return {
    version: '1.0',
    meta: { name: 'Test', createdAt: now, updatedAt: now },
    map: { type: 'ocad', filename: 'a.ocd', storage: { mode: 'embedded' }, scale: 4000, width: 100, height: 100, scaleSource: 'ocad' },
    controls: [], courses: [], classes: [], annotations: [], scaleBars: [], textLabels: [], imageOverlays: [],
  }
}

/** A spot with a clear match for `code`. */
async function spot(code: string): Promise<MapPoint> {
  const index = (await store().ensureFeatureIndex())!
  return index.features
    .filter(f => f.kind === 'point' && f.mapping.code === code)
    .map(f => f.rings[0][0])
    .find(p => clearMatch(index.suggest(p))?.code === code)!
}

const control = (id: string) => store().project!.controls.find(c => c.id === id)
const feature = (id: string) => control(id)?.description?.feature

async function place(pos: MapPoint) {
  const { id } = store().addControl('control', pos)!
  await store().autoFillDescription(id)
  return id
}
async function drag(id: string, pos: MapPoint) {
  store().beginMoveControl()
  store().moveControl(id, pos)
  await store().autoFillDescription(id)
}

describe('filling in descriptions from the map', () => {
  beforeEach(() => store().loadProject(makeProject(), mapData()))

  it('is part of placing the control: one undo removes both', async () => {
    const id = await place(await spot(BOULDER))
    expect(feature(id)).toBe(BOULDER)
    expect(store().undoStack).toHaveLength(1)
    store().undo()
    expect(store().project!.controls).toHaveLength(0)
    store().redo()
    expect(feature(id)).toBe(BOULDER)
  })

  it('follows the control when it moves, and undo restores it', async () => {
    const id = await place(await spot(BOULDER))
    await drag(id, await spot(TREE))
    expect(feature(id)).toBe(TREE)
    store().undo()
    expect(feature(id)).toBe(BOULDER)
    await drag(id, { x: 999999, y: 999999 })
    expect(control(id)!.description).toBeUndefined()
  })

  it('never replaces a feature the user chose, including in older projects', async () => {
    const id = await place(await spot(BOULDER))
    store().updateControlDescription(id, 'feature', '5.9')
    await drag(id, await spot(TREE))
    expect(feature(id)).toBe('5.9')

    const project = makeProject()
    project.controls = [{ id: 'old', type: 'control', code: 31, position: { x: 0, y: 0 }, description: { feature: '5.9' } }]
    store().loadProject(project, mapData())
    await drag('old', await spot(TREE))
    expect(feature('old')).toBe('5.9')
  })

  it('does not bring back a feature the user cleared', async () => {
    const id = await place(await spot(BOULDER))
    store().updateControlDescription(id, 'feature', undefined)
    await drag(id, await spot(TREE))
    expect(feature(id)).toBeUndefined()
  })

  it('keeps the other columns when the feature changes', async () => {
    const id = await place(await spot(BOULDER))
    store().updateControlDescription(id, 'dimensions', '1.5')
    await drag(id, { x: 999999, y: 999999 })
    expect(control(id)!.description).toMatchObject({ dimensions: '1.5' })
    expect(feature(id)).toBeUndefined()
  })

  it('leaves the finish alone', async () => {
    const { id } = store().addControl('finish', await spot(BOULDER))!
    await store().autoFillDescription(id)
    expect(feature(id)).toBeUndefined()
  })

  it('bulk fill only fills blanks, as one undo step', async () => {
    const boulder = store().addControl('control', await spot(BOULDER))!.id
    const chosen = store().addControl('control', await spot(TREE))!.id
    store().updateControlDescription(chosen, 'feature', '5.9')
    const nowhere = store().addControl('control', { x: 999999, y: 999999 })!.id
    const steps = store().undoStack.length
    expect(await store().bulkAutoFillDescriptions()).toEqual({ filled: 1, unclear: 0, empty: 1 })
    expect([feature(boulder), feature(chosen), feature(nowhere)]).toEqual([BOULDER, '5.9', undefined])
    expect(store().undoStack).toHaveLength(steps + 1)
  })

  it('ignores a map that was closed while it was being read', async () => {
    const pending = store().ensureFeatureIndex()
    store().loadProject(makeProject(), mapData())
    expect(await pending).toBeNull()
    expect(await store().ensureFeatureIndex()).not.toBeNull()
  })

  it('copes with an unreadable map', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    store().loadProject(makeProject(), new ArrayBuffer(10))
    const id = await place({ x: 0, y: 0 })
    expect(feature(id)).toBeUndefined()
    expect(await store().bulkAutoFillDescriptions()).toBeNull()
    warn.mockRestore()
  })
})
