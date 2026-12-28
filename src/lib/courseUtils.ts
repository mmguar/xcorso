import type { Control, Course, CourseControl, CourseLoop, CourseVariation, MapConfig, MapPoint, ControlType, EventSpec, CourseLayout, SubmapLayout } from '../types'
import { getSymbolDims, symbolScaleFactor, symbolLabelOffset } from './symbolSpec'
import { distance } from './geometry'

// IOF CMYK 35/85/0/0 converted to sRGB via US SWOP profile (same method as Purple Pen).
export const IOF_PURPLE = '#AA499B'

/** Distinct leg colors for the all-courses overview (controls stay IOF purple). */
const ALL_COURSES_OVERVIEW_PALETTE = [
  '#2563eb', // blue
  '#dc2626', // red
  '#16a34a', // green
  '#ca8a04', // amber
  '#0891b2', // cyan
  '#ea580c', // orange
  '#9333ea', // violet
  '#be185d', // pink
  '#4d7c0f', // olive
  '#7c3aed', // indigo
] as const

export function courseOverviewColor(courseIndex: number): string {
  return ALL_COURSES_OVERVIEW_PALETTE[courseIndex % ALL_COURSES_OVERVIEW_PALETTE.length]
}

export function controlsById(controls: Control[]): Map<string, Control> {
  return new Map(controls.map(c => [c.id, c]))
}

export function defaultControlLabel(control: { type: string; code: number; label?: string }): string {
  if (control.label) return control.label
  if (control.type === 'start') return `S${control.code}`
  if (control.type === 'finish') return `F${control.code}`
  return String(control.code)
}

/** Parse a user-typed control ID. Digits set the numeric code; anything else is
 * a custom label. Returns null when invalid: separators are rejected because the
 * "add controls by code" input splits on them. */
export function parseControlId(text: string): { code: number } | { label: string } | null {
  const id = text.trim()
  if (/^\d+$/.test(id)) {
    const code = parseInt(id, 10)
    return code > 0 ? { code } : null
  }
  return id && !/[\s,;-]/.test(id) ? { label: id } : null
}

const DEFAULT_PX_PER_MM = 4

export function unitsPerMm(map: MapConfig): number {
  if (map.type === 'ocad') return 100
  if (map.scaleMeasurement) {
    const { p1, p2, realWorldMeters } = map.scaleMeasurement
    const pixelDist = distance(p1, p2)
    if (pixelDist > 0 && map.scale > 0) {
      // realWorldMeters × 1000 = real-world mm; ÷ scale = mm on paper. Must stay
      // consistent with mapToMm/mmToMap in pdfExport.ts (same ×1000 factor).
      const mmOnPaper = (realWorldMeters * 1000) / map.scale
      return pixelDist / mmOnPaper
    }
  }
  return DEFAULT_PX_PER_MM
}

export function defaultLabelOffset(type: ControlType, upm: number, controlScale: number, spec: EventSpec = 'isom-2017', mapScale?: number): MapPoint {
  const sf = mapScale != null ? symbolScaleFactor(spec, mapScale) : 1
  return symbolLabelOffset(type, getSymbolDims(spec), upm * controlScale * sf)
}

export function buildSequenceMap(course: Course, controls: Control[]): Map<string, number[]> {
  const byId = controlsById(controls)
  const map = new Map<string, number[]>()
  let seq = 1
  for (const cc of course.controls) {
    const ctrl = byId.get(cc.controlId)
    if (ctrl && ctrl.type === 'control') {
      const existing = map.get(cc.controlId)
      if (existing) existing.push(seq)
      else map.set(cc.controlId, [seq])
      seq++
    }
  }
  return map
}

export function formatSequenceLabel(seqs: number[]): string {
  return seqs.join('/')
}

// ─── Submap utilities ─────────────────────────────────────────────────────

export interface Submap {
  index: number
  controls: CourseControl[]
  label: string
}

export function computeSubmaps(course: Course): Submap[] {
  const exchangeIndices: number[] = []
  for (let i = 0; i < course.controls.length; i++) {
    if (course.controls[i].exchangeMode) exchangeIndices.push(i)
  }
  if (exchangeIndices.length === 0) {
    return [{ index: 0, controls: course.controls, label: '1' }]
  }
  const submaps: Submap[] = []
  let start = 0
  for (let i = 0; i < exchangeIndices.length; i++) {
    const end = exchangeIndices[i]
    submaps.push({
      index: submaps.length,
      controls: course.controls.slice(start, end + 1),
      label: `Map ${submaps.length + 1}`,
    })
    start = end
  }
  submaps.push({
    index: submaps.length,
    controls: course.controls.slice(start),
    label: `Map ${submaps.length + 1}`,
  })
  return submaps
}

/**
 * The SubmapLayout for submap `index`. Submap 0 is the CourseLayout itself;
 * submaps 1..N-1 live in `layout.submapLayouts`. Returns undefined if missing.
 */
export function submapLayoutView(layout: CourseLayout, index: number): SubmapLayout | undefined {
  if (index <= 0) return layout
  return layout.submapLayouts?.[index - 1]
}

// ─── Loop utilities ────────────────────────────────────────────────────────

function extractBranches(course: Course, loop: CourseLoop): CourseControl[][] {
  const forkIndices: number[] = []
  for (let i = 0; i < course.controls.length; i++) {
    const cid = course.controls[i].controlId
    if (cid === loop.forkControlId || (loop.forkControlId2 && cid === loop.forkControlId2))
      forkIndices.push(i)
  }
  const branches: CourseControl[][] = []
  for (let i = 0; i < forkIndices.length - 1; i++) {
    branches.push(course.controls.slice(forkIndices[i] + 1, forkIndices[i + 1]))
  }
  return branches
}

export function resolveVariation(course: Course, variation: CourseVariation): CourseControl[] {
  const loops = course.loops ?? []
  if (loops.length === 0) return course.controls

  type Span = { start: number; end: number; loopIdx: number }
  const spans: Span[] = []
  for (let li = 0; li < loops.length; li++) {
    const loop = loops[li]
    const forkIndices: number[] = []
    for (let i = 0; i < course.controls.length; i++) {
      const cid = course.controls[i].controlId
      if (cid === loop.forkControlId || (loop.forkControlId2 && cid === loop.forkControlId2))
        forkIndices.push(i)
    }
    if (forkIndices.length < 2) continue
    spans.push({ start: forkIndices[0], end: forkIndices[forkIndices.length - 1], loopIdx: li })
  }
  spans.sort((a, b) => a.start - b.start)

  const result: CourseControl[] = []
  let cursor = 0

  for (const span of spans) {
    result.push(...course.controls.slice(cursor, span.start))

    const loop = loops[span.loopIdx]
    const branches = extractBranches(course, loop)
    const perm = variation.loopOrders.find(lo => lo.loopId === loop.id)
    const order = perm ? perm.order : branches.map((_, i) => i)

    if (loop.forkControlId2) {
      // Phi loop: alternate between two fork controls
      const forkCcs: CourseControl[] = []
      for (let i = span.start; i <= span.end; i++) {
        const cid = course.controls[i].controlId
        if (cid === loop.forkControlId || cid === loop.forkControlId2)
          forkCcs.push(course.controls[i])
      }
      for (let bi = 0; bi < order.length; bi++) {
        result.push(forkCcs[bi] ?? forkCcs[0])
        const branchIdx = order[bi]
        if (branchIdx >= 0 && branchIdx < branches.length)
          result.push(...branches[branchIdx])
      }
      result.push(forkCcs[forkCcs.length - 1])
    } else {
      // Butterfly: single fork control
      const forkCc = course.controls[span.start]
      for (const branchIdx of order) {
        result.push(forkCc)
        if (branchIdx >= 0 && branchIdx < branches.length)
          result.push(...branches[branchIdx])
      }
      result.push(course.controls[span.end])
    }
    cursor = span.end + 1
  }

  result.push(...course.controls.slice(cursor))
  return result
}

export function generateAllPermutations(course: Course): CourseVariation[] {
  const loops = course.loops ?? []
  if (loops.length === 0) return []

  function permutations(n: number): number[][] {
    if (n <= 1) return [[0]]
    const result: number[][] = []
    for (const perm of permutations(n - 1)) {
      for (let i = n - 1; i >= 0; i--) {
        result.push([...perm.slice(0, i), n - 1, ...perm.slice(i)])
      }
    }
    return result
  }

  const perLoop = loops.map(loop => {
    const branchCount = loop.branchNames.length
    return permutations(branchCount)
  })

  function cartesian(arrays: number[][][]): number[][][] {
    if (arrays.length === 0) return [[]]
    const [first, ...rest] = arrays
    const restCombos = cartesian(rest)
    const result: number[][][] = []
    for (const item of first) {
      for (const combo of restCombos) {
        result.push([item, ...combo])
      }
    }
    return result
  }

  const combos = cartesian(perLoop)
  return combos.map((combo) => {
    const nameParts = combo.map((order, li) =>
      order.map(idx => loops[li].branchNames[idx]).join('')
    )
    return {
      id: crypto.randomUUID(),
      name: nameParts.join('-'),
      loopOrders: combo.map((order, li) => ({
        loopId: loops[li].id,
        order,
      })),
    } satisfies CourseVariation
  })
}

/**
 * Bring loops and variations back in line with `course.controls`. Must run
 * after every change to a course's controls or loops: branches are derived from
 * the fork visits, so a stale loop drops branches or repeats the fork in the
 * exported variations. Drops loops with fewer than two branches. Variations
 * whose branch orders survive keep their id and relay leg.
 * Mutates the (draft) course in place.
 */
export function syncLoopVariations(course: Course): void {
  if (!course.loops) return
  const visits = (id: string) => course.controls.filter(cc => cc.controlId === id).length
  const loops: CourseLoop[] = []
  for (const loop of course.loops) {
    const first = visits(loop.forkControlId)
    const second = loop.forkControlId2 ? visits(loop.forkControlId2) : 0
    const branches = first + second - 1
    if (branches < 2 || first === 0 || (loop.forkControlId2 && second === 0)) continue
    loops.push(loop.branchNames.length === branches ? loop : {
      ...loop,
      branchNames: Array.from({ length: branches }, (_, i) => String.fromCharCode(65 + i)),
    })
  }
  if (loops.length === 0) {
    course.loops = undefined
    course.variations = undefined
    return
  }
  course.loops = loops

  const key = (v: CourseVariation) => loops
    .map(l => v.loopOrders.find(lo => lo.loopId === l.id)?.order.join(',') ?? '-')
    .join('|')
  const previous = new Map<string, CourseVariation>()
  for (const v of course.variations ?? []) {
    const k = key(v)
    // Removing a loop merges variations: prefer one that has a relay leg.
    if (!previous.has(k) || (previous.get(k)!.relayLeg == null && v.relayLeg != null)) previous.set(k, v)
  }
  course.variations = generateAllPermutations(course).map(v => {
    const old = previous.get(key(v))
    return old ? { ...v, id: old.id, ...(old.relayLeg != null ? { relayLeg: old.relayLeg } : {}) } : v
  })
}

export function clueSheetHiddenRestartView(
  controls: CourseControl[],
  breaks: number[] | undefined,
): { controls: CourseControl[]; breaks: number[] | undefined } {
  return {
    controls: controls.slice(1),
    breaks: breaks?.map(b => b - 1).filter(b => b > 0),
  }
}

// ─── Page plan ────────────────────────────────────────────────────────────

export interface PagePlan {
  pageCourse: Course
  clueSheetCourse: Course
  sheetBreaks: number[] | undefined
  seqOffset: number
  restartControlId: string | undefined
  trailingFlip: boolean
  trailingExchange: boolean
}

export function buildPagePlan(
  course: Course,
  submapIndex: number,
  controls: Control[],
  hideSubmapRestart: boolean,
  sheetBreaks: number[] | undefined,
): PagePlan {
  const submaps = computeSubmaps(course)
  const hasSubmaps = submaps.length > 1
  const submap = hasSubmaps ? submaps[submapIndex] : submaps[0]

  const pageCourse = hasSubmaps
    ? { ...course, controls: submap.controls, name: `${course.name} - ${submap.index + 1}` }
    : course

  let seqOffset = 0
  let restartControlId: string | undefined
  let clueSheetControls = submap.controls
  let breaks = sheetBreaks

  if (hasSubmaps && submap.index > 0) {
    const cMap = controlsById(controls)
    seqOffset = submaps.slice(0, submap.index).reduce((s, sm) =>
      s + sm.controls.filter(c => cMap.get(c.controlId)?.type === 'control').length, 0)
    if (hideSubmapRestart) {
      ;({ controls: clueSheetControls, breaks } = clueSheetHiddenRestartView(submap.controls, breaks))
    }
    const firstCtrl = cMap.get(submap.controls[0]?.controlId)
    if (firstCtrl) restartControlId = firstCtrl.id
  }

  const clueSheetCourse = clueSheetControls !== submap.controls
    ? { ...pageCourse, controls: clueSheetControls }
    : pageCourse

  let trailingFlip = false
  let trailingExchange = false
  if (hasSubmaps && submap.index < submaps.length - 1) {
    const lastCc = submap.controls[submap.controls.length - 1]
    if (lastCc?.exchangeMode === 'flip') trailingFlip = true
    else if (lastCc?.exchangeMode === 'exchange') trailingExchange = true
  }

  return { pageCourse, clueSheetCourse, sheetBreaks: breaks, seqOffset, restartControlId, trailingFlip, trailingExchange }
}

/** Synthetic course wrapping all project controls, sorted by code. Used for
 * all-controls clue sheets and PageOverlay tiling bounds. */
export function buildAllControlsCourse(controls: Control[]): Course {
  const sorted = [...controls].sort((a, b) => a.code - b.code)
  return {
    id: '__all_controls__',
    name: 'All Controls',
    type: 'linear',
    color: '#ea580c',
    controls: sorted.map(c => ({ id: c.id, controlId: c.id })),
  }
}
