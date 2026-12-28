import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const db = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).window = globalThis
  return { saved: [] as string[], meta: new Map<string, unknown>() }
})

vi.mock('../lib/persistence', () => ({
  debouncedSave: (id: string) => { db.saved.push(id) },
  loadProject: async () => null,
  setActiveId: async () => {},
  flushSave: async () => {},
  getSyncMeta: async (id: string) => db.meta.get(id) ?? null,
  setSyncMeta: async (id: string, sync: unknown) => { db.meta.set(id, sync) },
  clearSyncMeta: async (id: string) => { db.meta.delete(id) },
  setOnSaveError: () => {},
}))

import { useStore } from './index'
import { defaultEditor } from './types'
import { exportIofXml } from '../lib/iofExport'
import { hashProject } from '../lib/sync'
import type { SyncMeta } from '../lib/sync'
import type { Project } from '../types'

const now = '2026-01-01T00:00:00.000Z'

function makeProject(name = 'Test'): Project {
  return {
    version: '1.0',
    meta: { name, createdAt: now, updatedAt: now },
    map: {
      type: 'ocad', filename: 'a.ocd', storage: { mode: 'embedded' },
      scale: 10000, width: 100, height: 100, originX: 0, originY: 0,
      scaleSource: 'ocad',
    },
    controls: [], courses: [], classes: [], annotations: [],
    scaleBars: [], textLabels: [], imageOverlays: [],
    overprint: 1, overprintMode: 'simulated',
  }
}

const store = () => useStore.getState()
const syncMeta = () => db.meta.get('open') as SyncMeta

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  useStore.setState({
    project: makeProject(), projectId: 'open', projectRole: 'owner',
    undoStack: [], redoStack: [], editor: defaultEditor, projectRevision: 0,
    mapFileData: new ArrayBuffer(4), cloudUser: null, syncStatus: 'idle', syncConflict: null,
  })
  db.saved.length = 0
  db.meta.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('opening and creating projects', () => {
  it.each(['open', '__demo__'])('a file opened while %s is loaded gets its own id and is saved', (openId) => {
    useStore.setState({ projectId: openId })
    db.saved.length = 0
    store().loadProject(makeProject('From file'), null)
    expect(store().projectId).not.toBe(openId)
    expect(db.saved).toEqual([store().projectId])
  })

  it('a new project does not inherit the role, selection or sync state of the last one', () => {
    useStore.setState({
      projectRole: 'viewer', syncStatus: 'error',
      editor: { ...defaultEditor, selectedCourseId: 'gone' },
    })
    store().createProject('New', makeProject().map, new ArrayBuffer(4))
    expect(store().projectRole).toBe('owner')
    expect(store().syncStatus).toBe('idle')
    expect(store().editor.selectedCourseId).toBeNull()
    expect(store().addControl('control', { x: 1, y: 1 })).not.toBeNull()
    expect(db.saved).toContain(store().projectId)
  })
})

describe('cloud sync', () => {
  beforeEach(() => {
    useStore.setState({ cloudUser: { userId: 'u', email: 'a@example.com' } })
    db.meta.set('open', { cloudId: 'cloud', syncVersion: 1, syncedAt: now, mapHash: 'old' })
  })

  // `duringPut` runs once the project JSON has been sent, before the reply.
  function stubUpload(duringPut: () => void) {
    const sent: Project[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/map')) return Response.json({ hash: 'h' })
      if (url.endsWith('/history')) return Response.json({ history: [] })
      sent.push(JSON.parse(init!.body as string))
      duringPut()
      return Response.json({ version: 2 })
    })
    return sent
  }

  it('reports synced when nothing changed during the upload', async () => {
    stubUpload(() => {})
    await store().syncProject()
    expect(store().syncStatus).toBe('synced')
  })

  it.each(['syncProject', 'saveSnapshot'] as const)('%s: an in-place edit during the upload stays unsynced', async (action) => {
    const id = store().addControl('control', { x: 1, y: 1 })!.id
    const sent = stubUpload(() => store().moveControl(id, { x: 9, y: 9 }))
    await store()[action]()
    expect(sent[0].controls[0].position).toEqual({ x: 1, y: 1 })
    expect(store().syncStatus).toBe('idle')
    // The recorded hash must not cover the unsent edit, or it would never upload.
    expect(syncMeta().projectHash).not.toBe(await hashProject(store().project!))
  })

  it('does not mark another project synced after a switch mid-upload', async () => {
    stubUpload(() => store().loadProject(makeProject('Other'), null, 'other'))
    await store().syncProject()
    expect(store().projectId).toBe('other')
    expect(store().syncStatus).toBe('idle')
  })

  function stubRemote(mapStatus: number) {
    const remote = makeProject('Remote')
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/projects') return Response.json({ projects: [{ id: 'cloud', version: 2 }] })
      if (url.includes('/map/')) return new Response(new Uint8Array(8), { status: mapStatus })
      return Response.json({ ...remote, meta: { ...remote.meta, mapHash: 'new' } }, { headers: { 'X-Version': '2' } })
    })
  }

  it('keeps the local copy when the remote map fails to download', async () => {
    const before = { ...syncMeta(), projectHash: await hashProject(store().project!) }
    db.meta.set('open', before)
    stubRemote(500)
    await store().checkForRemoteUpdate()
    expect(store().project!.meta.name).toBe('Test')
    expect(syncMeta()).toEqual(before)

    stubRemote(200)
    await store().checkForRemoteUpdate()
    expect(store().project!.meta.name).toBe('Remote')
    expect(store().mapFileData!.byteLength).toBe(8)
    expect(syncMeta().mapHash).toBe('new')
  })

  it('still offers the conflict dialog when only the remote map is unavailable', async () => {
    db.meta.set('open', { ...syncMeta(), projectHash: 'something else' })
    stubRemote(500)
    await store().checkForRemoteUpdate()
    expect(store().syncConflict?.remoteProject.meta.name).toBe('Remote')
  })
})

describe('first sync', () => {
  beforeEach(() => useStore.setState({ cloudUser: { userId: 'u', email: 'a@example.com' } }))

  it('reuses the cloud project when the first upload failed', async () => {
    let created = 0, uploadOk = false
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/projects') return Response.json({ id: `cloud-${++created}` })
      if (!uploadOk) return Response.json({}, { status: 500 })
      return Response.json({ hash: 'h', version: 1 })
    })
    await store().syncProject()
    expect(store().syncStatus).toBe('error')
    uploadOk = true
    await store().syncProject()
    expect(store().syncStatus).toBe('synced')
    expect(created).toBe(1)
    expect(syncMeta().cloudId).toBe('cloud-1')
  })

  it.each(['syncProject', 'saveSnapshot'] as const)('%s never contacts the server for non-OCAD maps', async (action) => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const project = makeProject()
    project.map.type = 'pdf'
    useStore.setState({ project })
    await store()[action]()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(store().syncStatus).toBe('idle')
  })
})

describe('map file', () => {
  const georef = { easting: 1, northing: 2, utmZone: 32, hemisphere: 'N' as const, angleDeg: 0 }

  it('undo and redo across a replacement keep the new bounds and georeference', () => {
    store().setMapGeoref(georef)
    store().addControl('control', { x: 1, y: 1 })
    store().addControl('control', { x: 2, y: 2 })
    store().undo()
    store().replaceMapFile('b.ocd', 'ocad', new ArrayBuffer(8))
    expect(store().project!.map.georef).toBeUndefined()
    store().setMapDimensions(999, 888, -50, -60)
    store().setMapGeoref({ ...georef, easting: 7 })
    const expected = { filename: 'b.ocd', width: 999, height: 888, originX: -50, originY: -60, georef: { easting: 7 } }
    store().undo()
    expect(store().project!.controls).toHaveLength(0)
    expect(store().project!.map).toMatchObject(expected)
    store().redo()
    store().redo()
    expect(store().project!.controls).toHaveLength(2)
    expect(store().project!.map).toMatchObject(expected)
  })

  it('PDF calibration gives the true map scale', () => {
    // 100 mm on paper = 1 km → 1:10000; the PDF is rendered at 3 px per point.
    const px = 100 / 25.4 * 72 * 3
    store().setMapScaleMeasurement({ x: 0, y: 0 }, { x: px, y: 0 }, 1000, 3)
    expect(store().project!.map.scale).toBe(10000)
  })
})

describe('Score-O export', () => {
  function scoreXml(points?: number, scorePoints?: number) {
    const p = makeProject()
    p.controls = [
      { id: 's', type: 'start', code: 1, position: { x: 0, y: 0 } },
      { id: 'a', type: 'control', code: 31, position: { x: 1, y: 1 }, points },
    ]
    p.courses = [{ id: 'c', name: 'Score', type: 'score', color: '#000', controls: [{ id: '1', controlId: 's' }, { id: '2', controlId: 'a', scorePoints }] }]
    return exportIofXml(p)
  }

  it('exports points set in the UI, falling back to imported ones', () => {
    expect(scoreXml(30)).toContain('<Score>30</Score>')
    expect(scoreXml(30, 10)).toContain('<Score>30</Score>')
    expect(scoreXml(undefined, 10)).toContain('<Score>10</Score>')
    expect(scoreXml()).not.toContain('<Score>')
  })
})
