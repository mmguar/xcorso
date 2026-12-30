import { describe, it, expect, beforeEach, vi } from 'vitest'

// See history.test.ts: the store's transitive imports touch `window` at load.
vi.hoisted(() => {
  (globalThis as Record<string, unknown>).window = globalThis
})

import { useStore } from './index'
import { defaultEditor } from './types'
import { defaultControlLabel, parseControlId } from '../lib/courseUtils'
import { exportIofXml, exportIofXmlV2 } from '../lib/iofExport'
import { parseIofCode } from '../lib/iofImport'
import { validateProject } from '../lib/validation'
import type { Control, Project } from '../types'

const control = (id: string, code: number, extra: Partial<Control> = {}): Control =>
  ({ id, type: 'control', code, position: { x: code, y: 0 }, ...extra })

const ids = () => useStore.getState().project!.controls.map(defaultControlLabel)
const setId = (id: string, text: string) => useStore.getState().updateControlId(id, text)

beforeEach(() => {
  const now = '2026-01-01T00:00:00.000Z'
  useStore.setState({
    project: {
      version: '1.0',
      meta: { name: 'Test', createdAt: now, updatedAt: now },
      map: {
        type: 'ocad', filename: 'a.ocd', storage: { mode: 'embedded' },
        scale: 10000, width: 100, height: 100, originX: 0, originY: 0, scaleSource: 'ocad',
      },
      controls: [control('a', 31), control('b', 32), control('s', 1, { type: 'start' })],
      courses: [], classes: [], annotations: [],
      scaleBars: [], textLabels: [], imageOverlays: [],
      overprint: 1, overprintMode: 'simulated',
    } as Project,
    projectId: 'test-project', projectRole: 'owner',
    undoStack: [], redoStack: [], editor: defaultEditor, projectRevision: 0,
  })
})

describe('parseControlId', () => {
  it('splits numeric codes from text labels and rejects separators', () => {
    expect(parseControlId(' 42 ')).toEqual({ code: 42 })
    expect(parseControlId('31A')).toEqual({ label: '31A' })
    for (const bad of ['', '0', 'A 1', 'A-1', 'A,1', 'A;1']) expect(parseControlId(bad)).toBeNull()
  })
})

describe('updateControlId', () => {
  it('sets text, then goes back to a number', () => {
    setId('a', 'A1')
    expect(ids()).toEqual(['A1', '32', 'S1'])
    setId('a', '40')
    expect(ids()).toEqual(['40', '32', 'S1'])
    expect(useStore.getState().project!.controls[0].label).toBeUndefined()
  })

  it('rejects displayed duplicates, case-insensitively and across types', () => {
    setId('a', 'A1')
    for (const dup of ['a1', 's1']) setId('b', dup)
    expect(ids()).toEqual(['A1', '32', 'S1'])
  })

  it('unchanged or invalid input adds no undo entry', () => {
    for (const text of ['31', '', 'A 1']) setId('a', text)
    expect(useStore.getState().undoStack).toHaveLength(0)
  })

  it('a number hidden behind a text ID can be reused without a validation error', () => {
    setId('a', 'A1')
    setId('b', '31')
    expect(ids()).toEqual(['A1', '31', 'S1'])
    const dup = validateProject(useStore.getState().project!).criteria.find(c => c.id === 'duplicate-codes')
    expect(dup!.issues).toHaveLength(0)
  })

  it('reassign leaves text IDs alone', () => {
    setId('a', 'A1')
    useStore.getState().reassignControlIds()
    expect(ids()).toEqual(['A1', '31', 'S1'])
  })

  it('exports text IDs in both XML versions, escaped', () => {
    setId('a', 'A&1')
    const project = useStore.getState().project!
    expect(exportIofXml(project)).toContain('<Id>A&amp;1</Id>')
    expect(exportIofXmlV2(project)).toContain('<ControlCode>A&amp;1</ControlCode>')
  })
})

describe('parseIofCode', () => {
  it('keeps alphanumeric control IDs', () => {
    const next = { value: 31 }
    expect(parseIofCode('45', 'control', next)).toEqual({ code: 45 })
    expect(parseIofCode('31A', 'control', next)).toEqual({ code: 31, label: '31A' })
    expect(parseIofCode('A1', 'control', next)).toEqual({ code: 31, label: 'A1' })
  })
})
