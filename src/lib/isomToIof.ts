// OCAD map symbol → IOF 2018 control description code (column D).
// The main tables follow ISOM 2017-2 / ISSprOM 2019, which share a numbering.
// Symbols that aren't a control feature (contours, north lines, layout) are
// left out.

export interface IsomMapping {
  /** IOF description code (matches iofSymbols.ts) */
  code: string
  /**
   * Ground cover: nearly every spot is inside or next to some, so being there
   * says little about what the control is on. Suggested last, never auto-filled.
   */
  background?: boolean
}

const TABLE: Record<number, string> = {
  // Landforms
  104: '1.4',   // Earth bank
  105: '1.6',   // Earth wall
  106: '1.6',   // Ruined earth wall
  107: '1.7',   // Erosion gully or trench
  108: '1.8',   // Small erosion gully
  109: '1.10',  // Small knoll
  110: '1.10',  // Small elongated knoll
  111: '1.13',  // Small depression
  112: '1.14',  // Pit or hole
  115: '6.1',   // Prominent landform feature (defined per map)

  // Rock and boulders
  201: '2.1',   // Impassable cliff
  202: '2.1',   // Passable rock face
  203: '1.14',  // Rocky pit
  204: '2.4',   // Boulder
  205: '2.4',   // Large boulder
  206: '2.4',   // Gigantic boulder or rock pillar
  207: '2.6',   // Boulder cluster
  215: '2.10',  // Trench

  // Water
  301: '3.1',   // Uncrossable body of water
  302: '3.2',   // Shallow body of water
  303: '3.3',   // Waterhole
  304: '3.4',   // Crossable watercourse
  305: '3.4',   // Small crossable watercourse
  306: '3.5',   // Minor or seasonal watercourse
  309: '3.6',   // Narrow marsh
  311: '3.9',   // Well, fountain or water tank
  312: '3.10',  // Spring
  313: '6.1',   // Prominent water feature (defined per map)

  // Vegetation
  411: '4.5',   // Impassable vegetation
  415: '4.7',   // Distinct cultivation boundary
  416: '4.7',   // Distinct vegetation boundary
  417: '4.9',   // Prominent large tree
  418: '4.9',   // Prominent bush or small tree
  419: '6.1',   // Prominent vegetation feature (defined per map)

  // Man-made
  502: '5.1',   // Wide road
  503: '5.1',   // Road
  504: '5.2',   // Vehicle track
  505: '5.2',   // Footpath
  506: '5.2',   // Small footpath
  507: '5.2',   // Less distinct small footpath
  508: '5.3',   // Narrow ride
  509: '5.26',  // Railway
  510: '5.5',   // Power line
  511: '5.5',   // Major power line
  512: '5.4',   // Bridge or tunnel entrance
  513: '5.8',   // Wall
  514: '5.8',   // Ruined wall
  515: '5.8',   // Impassable wall
  516: '5.9',   // Fence
  517: '5.9',   // Ruined fence
  518: '5.9',   // Impassable fence
  519: '5.10',  // Crossing point
  521: '5.11',  // Building
  522: '5.23',  // Canopy
  523: '5.13',  // Ruin
  524: '5.15',  // High tower
  525: '5.15',  // Small tower
  526: '5.17',  // Cairn
  527: '5.18',  // Fodder rack
  530: '6.2',   // Prominent man-made feature, ring
  531: '6.1',   // Prominent man-made feature, x
  532: '5.24',  // Stairway
}

const BACKGROUND: Record<number, string> = {
  113: '1.15',  // Broken ground
  114: '1.15',  // Very broken ground
  208: '2.5',   // Boulder field
  209: '2.5',   // Dense boulder field
  210: '2.7',   // Stony ground, slow running
  211: '2.7',   // Stony ground, walk
  212: '2.7',   // Stony ground, fight
  214: '2.8',   // Bare rock
  307: '3.7',   // Uncrossable marsh
  308: '3.7',   // Marsh
  310: '3.7',   // Indistinct marsh
  401: '4.1',   // Open land
  402: '4.2',   // Open land with scattered trees
  403: '4.1',   // Rough open land
  404: '4.2',   // Rough open land with scattered trees
  406: '4.5',   // Vegetation, slow running
  407: '4.5',   // Vegetation, slow running, good visibility
  408: '4.5',   // Vegetation, walk
  409: '4.5',   // Vegetation, walk, good visibility
  410: '4.5',   // Vegetation, fight
  501: '5.12',  // Paved area
  520: '5.25',  // Area that shall not be entered
}

type Kind = 'point' | 'line' | 'area'

// ISOM 2000 and ISSOM 2007, the sets before 2017/2019, number things
// differently: 526 is a building there and a cairn now.
const OLD_TABLE: Record<number, string> = {
  // Landforms
  106: '1.4',   // Earth bank
  107: '1.6',   // Earth wall
  108: '1.6',   // Small earth wall
  109: '1.7',   // Erosion gully
  110: '1.8',   // Small erosion gully
  112: '1.10',  // Small knoll
  113: '1.10',  // Elongated knoll
  115: '1.13',  // Small depression
  116: '1.14',  // Pit
  118: '6.1',   // Special landform feature

  // Rock and boulders
  201: '2.1',   // Impassable cliff
  202: '2.2',   // Rock pillar
  203: '2.1',   // Passable rock face
  204: '1.14',  // Rocky pit
  205: '2.3',   // Cave
  206: '2.4',   // Boulder
  207: '2.4',   // Large boulder
  209: '2.6',   // Boulder cluster

  // Water
  301: '3.1',   // Lake
  302: '3.2',   // Pond
  303: '3.3',   // Waterhole
  304: '3.4',   // Uncrossable river
  305: '3.4',   // Crossable watercourse
  306: '3.4',   // Crossable small watercourse
  307: '3.5',   // Minor water channel
  308: '3.6',   // Narrow marsh
  312: '3.9',   // Well
  313: '3.10',  // Spring
  314: '6.1',   // Special water feature

  // Vegetation
  414: '4.7',   // Distinct cultivation boundary
  416: '4.7',   // Distinct vegetation boundary
  418: '4.9',   // Prominent large tree
  419: '4.9',   // Prominent bush or small tree
  420: '6.1',   // Prominent vegetation feature
  421: '4.5',   // Impassable vegetation

  // Man-made
  501: '5.1',   // Motorway
  502: '5.1',   // Major road
  503: '5.1',   // Minor road
  504: '5.1',   // Road
  505: '5.2',   // Vehicle track
  506: '5.2',   // Footpath
  507: '5.2',   // Small path
  508: '5.2',   // Less distinct small path
  509: '5.3',   // Narrow ride
  512: '5.4',   // Footbridge
  515: '5.26',  // Railway
  516: '5.5',   // Power line
  517: '5.5',   // Major power line
  518: '5.7',   // Tunnel
  519: '5.8',   // Stone wall
  520: '5.8',   // Ruined stone wall
  521: '5.8',   // High stone wall
  522: '5.9',   // Fence
  523: '5.9',   // Ruined fence
  524: '5.9',   // High fence
  525: '5.10',  // Crossing point
  526: '5.11',  // Building
  530: '5.13',  // Ruin
  535: '5.15',  // High tower
  536: '5.15',  // Small tower
  537: '5.17',  // Cairn
  538: '5.18',  // Fodder rack
  539: '6.2',   // Special man-made feature, ring
  540: '6.1',   // Special man-made feature, x
}

const OLD_BACKGROUND: Record<number, string> = {
  117: '1.15',  // Broken ground
  208: '2.5',   // Boulder field
  210: '2.7',   // Stony ground
  212: '2.8',   // Bare rock
  309: '3.7',   // Uncrossable marsh
  310: '3.7',   // Marsh
  311: '3.7',   // Indistinct marsh
  401: '4.1',   // Open land
  402: '4.2',   // Open land with scattered trees
  403: '4.1',   // Rough open land
  404: '4.2',   // Rough open land with scattered trees
  406: '4.5',   // Forest, slow running
  407: '4.5',   // Undergrowth, slow running
  408: '4.5',   // Forest, difficult to run
  409: '4.5',   // Undergrowth, difficult to run
  410: '4.5',   // Vegetation, very difficult to run
  528: '5.25',  // Permanently out of bounds
  529: '5.12',  // Paved area
}

// Sub-symbols that mean something else than their parent, by number with one
// decimal and kind (512.301 area → '5123 area'). null = not a control feature.
const SUBSYMBOLS: Record<string, string | null> = {
  '2032 point': '2.3',  // Cave with a distinct entrance
  '5011 line': null,    // Step or edge of paved area
  '5012 line': null,    // Step or edge of paved area at lower level
  '5122 line': '5.7',   // Underpass or tunnel
  '5123 area': '5.23',  // Area passable at two levels
  '5221 point': null,   // Pillar
}

const OLD_SUBSYMBOLS: Record<string, string | null> = {
  '3040 area': '3.1', '3043 area': '3.1', '3044 area': '3.1', // Impassable body of water
  '3050 area': '3.2',   // Passable body of water
  '5262 area': '5.23', '5262 line': '5.23', // Canopy
  '5263 point': null,   // Pillar
  '5291 line': null,    // Step or edge of paved area
}

/**
 * Whether a map uses the old numbering, judged by what kind of symbol a few
 * numbers are. `type` is ocad2geojson's: 1 point, 2 line, 3 area, 7 rectangle.
 */
export function usesOldSymbolSet(symbols: { symNum: number; type: number }[]): boolean {
  const has = (isom: number, ...types: number[]) =>
    symbols.some(s => Math.floor(s.symNum / 1000) === isom && types.includes(s.type))
  if (has(521, 3, 7)) return false                // building now, high stone wall then
  return has(526, 3, 7) || has(206, 1)            // building and boulder then
}

/**
 * Mapping for one map object. `ocadSym` is the OCAD symbol number × 1000
 * (521.001 → 521001).
 */
export function lookupIsom(ocadSym: number, kind: Kind, oldSet = false): IsomMapping | undefined {
  if (!oldSet && ocadSym === 203001) return { code: '2.3' } // Cave
  const sub = (oldSet ? OLD_SUBSYMBOLS : SUBSYMBOLS)[`${Math.floor(ocadSym / 100)} ${kind}`]
  if (sub !== undefined) return sub ? { code: sub } : undefined

  const isom = Math.floor(ocadSym / 1000)
  // Green drawn as a line is a hedge.
  if (kind === 'line' && ((isom >= 406 && isom <= 410) || isom === (oldSet ? 421 : 411))) return { code: '4.6' }
  const code = (oldSet ? OLD_TABLE : TABLE)[isom]
  if (code) return { code }
  // Points of a ground-cover symbol are its texture (single stones, dots).
  const cover = (oldSet ? OLD_BACKGROUND : BACKGROUND)[isom]
  return cover && kind !== 'point' ? { code: cover, background: true } : undefined
}
