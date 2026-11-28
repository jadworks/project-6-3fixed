import type { StoreMenuItem, StoreSpec } from './storesCatalog'

export type CarriedStoreItem = {
  storeId: string
  storeName: string
  item: StoreMenuItem
  grabbedAt: number
}

export type ShelfLocalSlot = {
  item: StoreMenuItem
  lx: number
  ly: number
  lz: number
  side: 'left' | 'right' | 'center'
}

export type StoreAisleZone = {
  id: 'left' | 'center' | 'right'
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export type StoreFloorPlan = {
  dimensions: {
    width: number
    depth: number
    height: number
    centerZ: number
    frontZ: number
    backZ: number
    wallThickness: number
  }
  threshold: {
    lx: number
    lz: number
    halfWidth: number
  }
  aisles: StoreAisleZone[]
  checkoutZone: {
    counterPos: { lx: number; ly: number; lz: number }
    counterSize: { sx: number; sy: number; sz: number }
    registerPos: { lx: number; ly: number; lz: number }
    registerSize: { sx: number; sy: number; sz: number }
    trimPos: { lx: number; ly: number; lz: number }
    trimSize: { sx: number; sy: number; sz: number }
    signPos: { lx: number; ly: number; lz: number }
    clerkPos: { lx: number; ly: number; lz: number }
  }
  safeZone: {
    pos: { lx: number; ly: number; lz: number }
    size: { sx: number; sy: number; sz: number }
    trimPos: { lx: number; ly: number; lz: number }
    interactPos: { lx: number; ly: number; lz: number }
  }
  wallShelving: Array<{ lx: number; ly: number; lz: number; sx: number; sy: number; sz: number }>
  shelves: ShelfLocalSlot[]
  displayCases: Array<{ lx: number; ly: number; lz: number; sx: number; sy: number; sz: number; glassY: number; glassSize: [number, number, number] }>
  cctvPos: { lx: number; ly: number; lz: number }
}

const RETAIL_CARRY_TYPES = new Set<StoreMenuItem['action']['type']>([
  'heal',
  'armor',
  'ammo',
  'weapon',
  'attachment',
  'mask',
  'outfit',
])

export function isRetailCarryItem(item: StoreMenuItem): boolean {
  return RETAIL_CARRY_TYPES.has(item.action.type)
}

/**
 * Arranges physical shelf/display pedestal positions inside the enlarged 14m x 12m store shell
 * (local X in [-7, +7], local Z in [-8, +4] with front doorway at lz = +4).
 */
export function computeShelfLayout(items: StoreMenuItem[]): ShelfLocalSlot[] {
  const retail = items.filter(isRetailCarryItem)
  const anchors: Array<{ lx: number; ly: number; lz: number; side: ShelfLocalSlot['side'] }> = [
    { lx: -4.85, ly: 1.12, lz: 1.5, side: 'left' },
    { lx: 4.85, ly: 1.12, lz: 1.5, side: 'right' },
    { lx: -4.85, ly: 1.12, lz: -0.7, side: 'left' },
    { lx: 4.85, ly: 1.12, lz: -0.7, side: 'right' },
    { lx: 0, ly: 1.08, lz: -1.35, side: 'center' },
    { lx: -4.85, ly: 1.12, lz: -2.85, side: 'left' },
    { lx: 4.85, ly: 1.12, lz: -2.85, side: 'right' },
    { lx: 2.35, ly: 1.08, lz: -2.55, side: 'center' },
  ]
  return retail.map((item, idx) => {
    const slot = anchors[idx % anchors.length]
    return {
      item,
      lx: slot.lx,
      ly: slot.ly,
      lz: slot.lz,
      side: slot.side,
    }
  })
}

/**
 * Modular floor-plan generator separating checkout counter, walkable aisles,
 * dynamic shelf placements, optional glass display cases, back-room safe, and store threshold.
 */
export function generateStoreFloorPlan(spec: Pick<StoreSpec, 'items' | 'hasDisplayCases'>): StoreFloorPlan {
  const width = 14
  const depth = 12
  const height = 4.6
  const centerZ = -2
  const frontZ = centerZ + depth / 2
  const backZ = centerZ - depth / 2
  const wallThickness = 0.42

  const aisles: StoreAisleZone[] = [
    { id: 'left', minX: -5.2, maxX: -2.0, minZ: -3.6, maxZ: 3.2 },
    { id: 'center', minX: -1.9, maxX: 1.9, minZ: -4.2, maxZ: 3.5 },
    { id: 'right', minX: 2.0, maxX: 5.2, minZ: -3.6, maxZ: 3.2 },
  ]

  const displayCases = spec.hasDisplayCases
    ? [0.85, 2.25].map(caseZ => ({
        lx: 2.85,
        ly: 0.45,
        lz: caseZ,
        sx: 1.55,
        sy: 0.9,
        sz: 0.75,
        glassY: 1.15,
        glassSize: [1.5, 0.52, 0.7] as [number, number, number],
      }))
    : []

  return {
    dimensions: { width, depth, height, centerZ, frontZ, backZ, wallThickness },
    threshold: { lx: 0, lz: frontZ, halfWidth: 1.7 },
    aisles,
    checkoutZone: {
      counterPos: { lx: -3.4, ly: 0.54, lz: -5.1 },
      counterSize: { sx: 4.8, sy: 1.08, sz: 1.0 },
      registerPos: { lx: -2.1, ly: 1.28, lz: -5.05 },
      registerSize: { sx: 0.66, sy: 0.38, sz: 0.5 },
      trimPos: { lx: -3.4, ly: 1.06, lz: -4.58 },
      trimSize: { sx: 4.7, sy: 0.08, sz: 0.06 },
      signPos: { lx: -3.4, ly: 2.6, lz: -5.1 },
      clerkPos: { lx: -3.4, ly: 0, lz: -6.35 },
    },
    safeZone: {
      pos: { lx: 4.6, ly: 0.74, lz: -6.35 },
      size: { sx: 1.22, sy: 1.48, sz: 1.0 },
      trimPos: { lx: 4.6, ly: 0.88, lz: -5.82 },
      interactPos: { lx: 4.6, ly: 0.9, lz: -5.85 },
    },
    wallShelving: [
      { lx: -6.05, ly: 0.9, lz: -0.7, sx: 0.9, sy: 1.8, sz: 5.8 },
      { lx: 6.05, ly: 0.9, lz: -0.7, sx: 0.9, sy: 1.8, sz: 5.8 },
    ],
    shelves: computeShelfLayout(spec.items),
    displayCases,
    cctvPos: { lx: -5.6, ly: 3.7, lz: 2.8 },
  }
}

export function grabShelfItem(
  current: CarriedStoreItem | null,
  store: Pick<StoreSpec, 'id' | 'name'>,
  item: StoreMenuItem,
  now = Date.now(),
): { carried: CarriedStoreItem; replacedPrevious: boolean } {
  return {
    carried: {
      storeId: store.id,
      storeName: store.name,
      item,
      grabbedAt: now,
    },
    replacedPrevious: Boolean(current),
  }
}

export function resolveCounterCheckout(
  carried: CarriedStoreItem | null,
  storeId: string,
  money: number,
): {
  status: 'paid' | 'insufficient_funds' | 'no_matching_item'
  item?: StoreMenuItem
  price: number
  nextMoney: number
} {
  if (!carried || carried.storeId !== storeId) {
    return { status: 'no_matching_item', price: 0, nextMoney: money }
  }
  const price = Math.max(0, carried.item.price)
  if (money < price) {
    return { status: 'insufficient_funds', item: carried.item, price, nextMoney: money }
  }
  return {
    status: 'paid',
    item: carried.item,
    price,
    nextMoney: money - price,
  }
}

export function resolveExitTheft(
  carried: CarriedStoreItem | null,
  isInsideAnyStore: boolean,
): {
  stolen: boolean
  item?: StoreMenuItem
  storeId?: string
  storeName?: string
} {
  if (!carried || isInsideAnyStore) {
    return { stolen: false }
  }
  return {
    stolen: true,
    item: carried.item,
    storeId: carried.storeId,
    storeName: carried.storeName,
  }
}
