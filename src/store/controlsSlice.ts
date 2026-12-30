import { parseControlId } from '../lib/courseUtils'
import type { Control, ControlType, MapPoint } from '../types'
import type { SetState, GetState, StoreHelpers } from './types'
import { clearMatch } from '../lib/mapFeatures'
import { defaultControlLabel, syncLoopVariations } from '../lib/courseUtils'

function setFeature(c: Control, feature: string | undefined): Control {
  const description = { ...c.description, feature }
  const empty = Object.values(description).every(v => v === undefined)
  return { ...c, description: empty ? undefined : description, autoFeature: feature ? true : undefined }
}

function nextControlCode(controls: Control[], skipCodes?: number[]): number {
  const used = new Set(controls.filter(c => c.type === 'control').map(c => c.code))
  const skip = new Set(skipCodes)
  let code = 31
  while (used.has(code) || skip.has(code)) code++
  return code
}

function nextTypeCode(controls: Control[], type: ControlType): number {
  const codes = controls.filter(c => c.type === type).map(c => c.code)
  if (codes.length === 0) return 1
  return Math.max(...codes) + 1
}

export function createControlsSlice(_set: SetState, get: GetState, h: StoreHelpers) {
  const ctrlName = (id: string) => {
    const c = get().project?.controls.find(c => c.id === id)
    return c ? defaultControlLabel(c) : '?'
  }

  return {
    addControl: (type: ControlType, position: MapPoint, code?: number): Control | null => {
      const { project } = get()
      if (!project) throw new Error('No project')
      let finalCode = code ?? 0
      if (type === 'control' && !code) finalCode = nextControlCode(project.controls, project.skipCodes)
      if (type === 'start' && !code) finalCode = nextTypeCode(project.controls, 'start')
      if (type === 'finish' && !code) finalCode = nextTypeCode(project.controls, 'finish')
      const control: Control = { id: crypto.randomUUID(), type, code: finalCode, position }
      // null when blocked (viewer/locked) — callers must not act on a control
      // that never made it into the project.
      return h.mutateProject(p => { p.controls.push(control) }, `Add ${type} ${finalCode}`) ? control : null
    },

    beginMoveControl: (label?: string) => h.pushUndoSnapshot(label ?? 'Move control'),

    moveControl: (id: string, position: MapPoint) => {
      h.mutateProjectSilent(p => {
        const i = p.controls.findIndex(c => c.id === id)
        if (i === -1) return false
        p.controls = p.controls.map((c, j) => (j === i ? { ...c, position } : c))
      })
    },

    // Split a control that is shared across courses: leave the original where it
    // was (it stays in the other courses) and create a brand-new control at the
    // drop position, repointing every reference in `courseId` to it. The new
    // control inherits only its type — fresh code, no description/label/points.
    splitControl: (controlId: string, courseId: string, newPos: MapPoint, originPos: MapPoint): Control | null => {
      const { project } = get()
      if (!project) throw new Error('No project')
      const orig = project.controls.find(c => c.id === controlId)
      if (!orig) throw new Error('Control not found')
      const code = orig.type === 'control'
        ? nextControlCode(project.controls, project.skipCodes)
        : nextTypeCode(project.controls, orig.type)
      const newControl: Control = { id: crypto.randomUUID(), type: orig.type, code, position: newPos }
      const ok = h.mutateProject(p => {
        const o = p.controls.find(c => c.id === controlId)
        if (o) o.position = originPos
        p.controls.push(newControl)
        const course = p.courses.find(c => c.id === courseId)
        if (course) {
          course.controls.forEach(cc => { if (cc.controlId === controlId) cc.controlId = newControl.id })
          course.loops?.forEach(l => {
            if (l.forkControlId === controlId) l.forkControlId = newControl.id
            if (l.forkControlId2 === controlId) l.forkControlId2 = newControl.id
          })
        }
      }, `Split control ${code}`)
      return ok ? newControl : null
    },

    beginMoveControlLabel: (label?: string) => h.pushUndoSnapshot(label ?? 'Move label'),

    moveControlLabel: (id: string, offset: MapPoint) => {
      h.mutateProjectSilent(p => {
        const i = p.controls.findIndex(c => c.id === id)
        if (i === -1) return false
        p.controls = p.controls.map((c, j) => (j === i ? { ...c, labelOffset: offset } : c))
      })
    },

    deleteControl: (id: string) => {
      const ctrl = get().project?.controls.find(c => c.id === id)
      if (!ctrl) return
      const ok = h.mutateProject(p => {
        p.controls = p.controls.filter(c => c.id !== id)
        p.courses.forEach(course => {
          course.controls = course.controls.filter(cc => cc.controlId !== id)
          syncLoopVariations(course)
        })
      }, `Delete ${defaultControlLabel(ctrl)}`)
      if (!ok) return
      _set(state => ({
        editor: { ...state.editor, selectedControlId: state.editor.selectedControlId === id ? null : state.editor.selectedControlId },
      }))
    },

    updateControlId: (id: string, text: string) => {
      const { project } = get()
      const old = project?.controls.find(c => c.id === id)
      const parsed = parseControlId(text)
      if (!project || !old || !parsed) return
      const newId = 'label' in parsed ? parsed.label : String(parsed.code)
      if (newId === defaultControlLabel(old)) return
      // IDs are compared as displayed (and exported), across all types.
      const key = newId.toUpperCase()
      if (project.controls.some(c => c.id !== id && defaultControlLabel(c).toUpperCase() === key)) return
      h.mutateProject(p => {
        const c = p.controls.find(c => c.id === id)
        if (!c) return false
        if ('label' in parsed) {
          c.label = parsed.label
        } else {
          c.code = parsed.code
          delete c.label
        }
      }, `Renumber ${defaultControlLabel(old)} → ${newId}`)
    },

    updateControlLabel: (id: string, label: string) => {
      h.mutateProject(p => {
        const c = p.controls.find(c => c.id === id)
        if (!c) return false
        c.label = label || undefined
      }, `Edit label ${ctrlName(id)}`)
    },

    updateControlPoints: (id: string, points: number | undefined) => {
      h.mutateProject(p => {
        const c = p.controls.find(c => c.id === id)
        if (!c) return false
        c.points = points
      }, `Edit points ${ctrlName(id)}`)
    },

    updateControlDescription: (id: string, field: string, value: string | undefined) => {
      h.mutateProject(p => {
        const c = p.controls.find(c => c.id === id)
        if (!c) return false
        if (!c.description) c.description = {}
        ;(c.description as Record<string, string | undefined>)[field] = value
        if (field === 'feature') c.autoFeature = false
        if (Object.values(c.description).every(v => v === undefined)) {
          c.description = undefined
        }
      }, `Edit description ${ctrlName(id)}`)
    },

    // Called after a control is placed or moved. Only fills in a clear match,
    // and never touches a feature the user chose or cleared. No undo entry of
    // its own: it belongs to the placement or move that triggered it.
    autoFillDescription: async (controlId: string) => {
      const find = () => get().project?.controls.find(c => c.id === controlId)
      const mayFill = (c: Control) => c.type !== 'finish' && (c.autoFeature ?? !c.description?.feature)
      const control = find()
      if (!control || !mayFill(control)) return
      const { x, y } = control.position
      const index = await get().ensureFeatureIndex()
      if (!index) return
      // The first call waits for the map to be read; the control may have been
      // edited, moved, undone or closed by now.
      const current = find()
      if (!current || !mayFill(current) || current.position.x !== x || current.position.y !== y) return
      const feature = clearMatch(index.suggest(current.position))?.code
      if (feature === current.description?.feature) return
      h.mutateProjectSilent(p => {
        p.controls = p.controls.map(c => (c.id === controlId ? setFeature(c, feature) : c))
      })
    },

    // Fills every control without a feature that has a clear match. An explicit
    // request, so it includes features the user cleared earlier. Null when the
    // map has no symbols we know, so there is nothing to go by.
    bulkAutoFillDescriptions: async () => {
      const index = await get().ensureFeatureIndex()
      const { project } = get()
      if (!index?.features.length || !project) return null
      const result = { filled: 0, unclear: 0, empty: 0 }
      const fills = new Map<string, string>()
      for (const c of project.controls) {
        if (c.type === 'finish' || c.description?.feature) continue
        const suggestions = index.suggest(c.position)
        const match = clearMatch(suggestions)
        if (match) fills.set(c.id, match.code)
        else if (suggestions.length > 0) result.unclear++
        else result.empty++
      }
      if (fills.size > 0) {
        const ok = h.mutateProject(p => {
          p.controls = p.controls.map(c => (fills.has(c.id) ? setFeature(c, fills.get(c.id)) : c))
        }, `Auto-fill ${fills.size} descriptions`)
        if (ok) result.filled = fills.size
      }
      return result
    },

    updateSkipCodes: (codes: number[]) => {
      h.mutateProject(p => {
        if (codes.length > 0) p.skipCodes = codes
        else delete p.skipCodes
      }, 'Update skip codes')
    },

    reassignControlIds: () => {
      h.mutateProject(p => {
        const skip = new Set(p.skipCodes)
        // Custom text IDs are left alone; only numbered controls are renumbered.
        const regulars = p.controls.filter(c => c.type === 'control' && !c.label).sort((a, b) => a.code - b.code)
        let code = 31
        for (const ctrl of regulars) {
          while (skip.has(code)) code++
          ctrl.code = code
          code++
        }
      }, 'Reassign control IDs')
    },
  }
}
