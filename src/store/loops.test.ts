import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).window = globalThis
})

import { useStore } from './index'
import { defaultEditor } from './types'
import { resolveVariation } from '../lib/courseUtils'
import { exportIofXml } from '../lib/iofExport'
import type { Project } from '../types'

const store = () => useStore.getState()
const course = () => store().project!.courses[0]
/** Each variation as "name:controlIds". */
const variations = () => (course().variations ?? []).map(v => `${v.name}:${resolveVariation(course(), v).map(c => c.controlId).join('')}`).sort()

/** One course visiting `ids` in order; s = start, f = finish. */
function load(ids: string) {
  const now = '2026-01-01T00:00:00.000Z'
  const project: Project = {
    version: '1.0',
    meta: { name: 'Test', createdAt: now, updatedAt: now },
    map: { type: 'ocad', filename: 'a.ocd', storage: { mode: 'embedded' }, scale: 10000, width: 100, height: 100, scaleSource: 'ocad' },
    controls: [...'shkabdef'].map((id, i) => ({
      id, code: 31 + i, position: { x: i * 100, y: i * 50 },
      type: id === 's' ? 'start' : id === 'f' ? 'finish' : 'control',
    })),
    courses: [{ id: 'c', name: 'C', type: 'linear', color: '#000', controls: [...ids].map((controlId, i) => ({ id: `cc${i}`, controlId })) }],
    classes: [], annotations: [], scaleBars: [], textLabels: [], imageOverlays: [],
  }
  useStore.setState({ project, projectId: 'p', projectRole: 'owner', undoStack: [], redoStack: [], editor: defaultEditor, mapFileData: null })
}

describe('butterfly loops follow the course', () => {
  beforeEach(() => {
    load('shahbhf')
    store().toggleCourseLoop('c', 'h')
  })

  it('adds a branch when the fork is visited again', () => {
    store().addControlToCourse('c', 'd')
    store().addControlToCourse('c', 'h')
    expect(variations()).toEqual(['ABC:shahbhdhf', 'ACB:shahdhbhf', 'BAC:shbhahdhf', 'BCA:shbhdhahf', 'CAB:shdhahbhf', 'CBA:shdhbhahf'])
    store().removeControlFromCourse('c', course().controls[7].id)
    expect(variations()).toEqual(['AB:shahbhdf', 'BA:shbhahdf'])
  })

  it('adding by code also adds a branch', () => {
    store().addControlsToCourseByCode('c', [36, 32]) // d, h
    expect(course().variations).toHaveLength(6)
  })

  it('drops the loop when too few fork visits remain', () => {
    store().removeControlFromCourse('c', 'cc5')
    expect(course().loops).toBeUndefined()
    expect(course().variations).toBeUndefined()
    store().undo()
    expect(variations()).toEqual(['AB:shahbhf', 'BA:shbhahf'])
  })

  it('drops the loop when the fork control is deleted', () => {
    store().deleteControl('h')
    expect(course().loops).toBeUndefined()
  })

  it('keeps ids and relay legs through an unrelated edit', () => {
    store().setRelayLegs('c', 2)
    store().setVariationRelayLeg('c', course().variations![1].id, 2)
    const before = course().variations
    store().addControlToCourse('c', 'd')
    expect(course().variations).toEqual(before)
  })

  it('stays a loop when the fork control is split off', () => {
    const split = store().splitControl('h', 'c', { x: 5, y: 5 }, { x: 0, y: 0 })!
    expect(course().loops![0].forkControlId).toBe(split.id)
    expect(variations()[1]).toBe(`BA:s${split.id}b${split.id}a${split.id}f`)
  })

  it('assigns classes to the course family, since the plain course is not exported', () => {
    store().addClass('M21', 'c')
    const assignment = () => exportIofXml(store().project!).match(/<ClassCourseAssignment>[^]*?<\/ClassCourseAssignment>/)![0]
    expect(assignment()).toContain('<CourseFamily>C</CourseFamily>')
    expect(assignment()).not.toContain('<CourseName>')
    store().setRelayLegs('c', 2)
    expect(assignment()).toContain('<CourseFamily>C</CourseFamily>')
    store().setVariationRelayLeg('c', course().variations![0].id, 1)
    expect(assignment()).toContain(`<CourseName>C - ${course().variations![0].name}</CourseName>`)
    store().toggleCourseLoop('c', 'h')
    expect(assignment()).toContain('<CourseName>C</CourseName>')
  })
})

it('turning off one of two loops leaves no duplicate variations', () => {
  load('shahbhkdkekf')
  store().toggleCourseLoop('c', 'h')
  store().toggleCourseLoop('c', 'k')
  expect(course().variations).toHaveLength(4)
  store().toggleCourseLoop('c', 'k')
  expect(variations()).toEqual(['AB:shahbhkdkekf', 'BA:shbhahkdkekf'])
})

it('phi loops grow and disappear with their forks', () => {
  load('shakbhf')
  store().togglePhiLoop('c', 'h', 'k')
  expect(course().variations).toHaveLength(2)
  store().addControlToCourse('c', 'd')
  store().addControlToCourse('c', 'k')
  expect(course().variations).toHaveLength(6)
  store().deleteControl('k')
  expect(course().loops).toBeUndefined()
})
