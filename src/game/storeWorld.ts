import * as THREE from 'three'
import { createSignTexture } from './textures'
import { STORES_CATALOG, type StoreMenuItem, type StoreSpec } from './storesCatalog'
import { generateStoreFloorPlan } from './storeShopping'
import type { ConductTier } from './gta6Systems'
import type { WorldCollider } from './viceWorld'

export type StoreStatus = 'open' | 'holdup_active' | 'alarm_locked' | 'robbed_cooldown'

export type StoreShelfSlotRuntime = {
  item: StoreMenuItem
  worldPos: THREE.Vector3
  propMesh: THREE.Mesh
  pedestalMesh: THREE.Mesh
}

export type StoreRuntimeState = {
  spec: StoreSpec
  root: THREE.Group
  worldCenter: THREE.Vector3
  registerWorldPos: THREE.Vector3
  safeWorldPos: THREE.Vector3
  cctvWorldPos: THREE.Vector3
  cctvMesh: THREE.Mesh
  cctvLedMesh: THREE.Mesh
  cctvActive: boolean
  displayCaseMeshes: THREE.Mesh[]
  shelfSlots: StoreShelfSlotRuntime[]
  casesBroken: number
  clerkGroup: THREE.Group
  clerkLeftArm: THREE.Object3D
  clerkRightArm: THREE.Object3D
  guardGroup: THREE.Group | null
  guardDown: boolean
  guardFireCooldown: number
  ringMesh: THREE.Mesh
  ringMat: THREE.MeshBasicMaterial
  holdupActive: boolean
  intimidation: number
  registerProgress: number
  registerRobbed: boolean
  safeProgress: number
  safeCracked: boolean
  alarmTriggered: boolean
  silentAlarmTimer: number
  robbedCooldown: number
}

export type StoreProximity = {
  store: StoreRuntimeState
  isInside: boolean
  nearCounter: boolean
  nearSafe: boolean
  nearShelfSlot: StoreShelfSlotRuntime | null
  distance: number
}

export type StoreStepEvent = {
  alarmTriggered?: StoreSpec
  registerCleared?: { spec: StoreSpec; cash: number }
  safeCracked?: { spec: StoreSpec; loot: number }
  guardDamagePlayer: number
  callout?: string
  holdupEnded?: boolean
}

export const STORE_SHELL_WIDTH = 14
export const STORE_SHELL_DEPTH = 12
export const STORE_SHELL_CENTER_Z = -2

const SHARED_CUBE = new THREE.BoxGeometry(1, 1, 1)
const SHARED_CYL = new THREE.CylinderGeometry(0.18, 0.2, 0.55, 10)
const SHARED_SPHERE = new THREE.SphereGeometry(0.2, 10, 8)
const SHARED_RING = new THREE.RingGeometry(1.15, 1.48, 28)

export function getStoreStatus(store: Pick<StoreRuntimeState, 'holdupActive' | 'alarmTriggered' | 'robbedCooldown'>): StoreStatus {
  if (store.holdupActive) return 'holdup_active'
  if (store.robbedCooldown > 0) return 'robbed_cooldown'
  if (store.alarmTriggered) return 'alarm_locked'
  return 'open'
}

export function getCooldownRemaining(store: Pick<StoreRuntimeState, 'robbedCooldown'>): number {
  return Math.max(0, Math.ceil(store.robbedCooldown))
}

export function isPointInsideStore(store: Pick<StoreRuntimeState, 'spec' | 'worldCenter'>, pos: THREE.Vector3): boolean {
  const dx = pos.x - store.worldCenter.x
  const dz = pos.z - store.worldCenter.z
  const c = Math.cos(-store.spec.facing)
  const sAng = Math.sin(-store.spec.facing)
  const lx = dx * c - dz * sAng
  const lz = dx * sAng + dz * c
  return Math.abs(lx) < 6.65 && lz > -7.65 && lz < 3.65
}

/**
 * Renders and simulates all 20 walk-in, enterable, interactive, and robbable 3D stores
 * across Vice Bay Nights with expanded 14m x 12m interiors, interactive shelves/displays,
 * visible checkout counters, shootable CCTV cameras, smashable display cases, clerk & guard AI,
 * holdup intimidation physics, and back-room safes.
 */
export class StoreWorld {
  readonly states: StoreRuntimeState[] = []
  readonly colliders: WorldCollider[] = []
  private readonly signMaterials = new Map<string, THREE.MeshBasicMaterial>()
  private readonly caisseSignMat = new THREE.MeshBasicMaterial({
    map: createSignTexture('CAISSE / CHECKOUT', '#13222d', '#77e6e7'),
    side: THREE.DoubleSide,
  })
  private readonly glassMat = new THREE.MeshStandardMaterial({
    color: '#9ee6f5',
    transparent: true,
    opacity: 0.45,
    roughness: 0.15,
    metalness: 0.25,
  })
  private readonly brokenGlassMat = new THREE.MeshStandardMaterial({
    color: '#3f565d',
    transparent: true,
    opacity: 0.18,
    roughness: 0.8,
  })
  private readonly darkMetalMat = new THREE.MeshStandardMaterial({ color: '#242b33', roughness: 0.5, metalness: 0.55 })
  private readonly shelfWoodMat = new THREE.MeshStandardMaterial({ color: '#4c3b2f', roughness: 0.78, metalness: 0.1 })
  private readonly safeMat = new THREE.MeshStandardMaterial({ color: '#394652', roughness: 0.4, metalness: 0.72 })
  private readonly registerMat = new THREE.MeshStandardMaterial({
    color: '#1b262d',
    emissive: '#3fe0b0',
    emissiveIntensity: 0.65,
    roughness: 0.35,
  })
  private readonly counterMat = new THREE.MeshStandardMaterial({ color: '#d7cdb8', roughness: 0.72 })
  private readonly floorMat = new THREE.MeshStandardMaterial({ color: '#cec6b6', roughness: 0.85 })
  private readonly roofMat = new THREE.MeshStandardMaterial({ color: '#e8e0cf', roughness: 0.82 })
  private readonly skinMat = new THREE.MeshStandardMaterial({ color: '#dca47e', roughness: 0.72 })
  private readonly guardMat = new THREE.MeshStandardMaterial({ color: '#263954', roughness: 0.75 })
  private time = 0

  constructor(private readonly scene: THREE.Scene) {
    for (const spec of STORES_CATALOG) {
      this.states.push(this.buildStore(spec))
    }
  }

  private buildStore(spec: StoreSpec): StoreRuntimeState {
    const root = new THREE.Group()
    root.name = `store:${spec.id}`
    root.position.set(spec.x, 0, spec.z)
    root.rotation.y = spec.facing

    const plan = generateStoreFloorPlan(spec)
    const { width: W, depth: D, height: H, centerZ: cz, frontZ, backZ, wallThickness: thick } = plan.dimensions
    const wallMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.78 })
    const accentMat = new THREE.MeshStandardMaterial({
      color: spec.accent,
      emissive: spec.accent,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    })

    const addLocalBox = (
      mat: THREE.Material,
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      cast = true,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(SHARED_CUBE, mat)
      m.position.set(lx, ly, lz)
      m.scale.set(sx, sy, sz)
      m.castShadow = cast
      m.receiveShadow = true
      root.add(m)
      return m
    }

    // Expanded 14m x 12m interior tiled floor & roof (doorway remains at local +4.0)
    addLocalBox(this.floorMat, 0, 0.04, cz, W - 0.1, 0.08, D - 0.1, false)
    addLocalBox(this.roofMat, 0, H + 0.18, cz, W + 0.6, 0.36, D + 0.6, true)

    // Walk-in open-doorway outer shell (3.4m wide front opening at local +Z = +4.0)
    addLocalBox(wallMat, 0, H / 2, backZ + thick / 2, W, H, thick) // Back
    addLocalBox(wallMat, -W / 2 + thick / 2, H / 2, cz, thick, H, D) // Left
    addLocalBox(wallMat, W / 2 - thick / 2, H / 2, cz, thick, H, D) // Right
    addLocalBox(wallMat, -4.35, H / 2, frontZ - thick / 2, 5.3, H, thick) // Front-L
    addLocalBox(wallMat, 4.35, H / 2, frontZ - thick / 2, 5.3, H, thick) // Front-R
    addLocalBox(wallMat, 0, H - 0.55, frontZ - thick / 2, 3.4, 1.1, thick) // Door lintel

    // Neon trim & exterior store marquee sign above entrance (+Z face)
    addLocalBox(accentMat, 0, H - 0.1, frontZ + 0.16, W * 0.88, 0.16, 0.12, false)
    let signMat = this.signMaterials.get(spec.id)
    if (!signMat) {
      signMat = new THREE.MeshBasicMaterial({
        map: createSignTexture(spec.name.toUpperCase().slice(0, 22), '#1b2c3b', '#fff4d8'),
        side: THREE.DoubleSide,
      })
      this.signMaterials.set(spec.id, signMat)
    }
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.75), signMat)
    signMesh.position.set(0, H + 0.55, frontZ + 0.25)
    root.add(signMesh)

    // Register colliders in world coordinates matching rotationY = spec.facing
    const pushCollider = (lx: number, ly: number, lz: number, hw: number, hh: number, hd: number) => {
      const worldPt = new THREE.Vector3(lx, ly, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.facing).add(root.position)
      this.colliders.push({
        center: worldPt,
        halfExtents: new THREE.Vector3(hw, hh, hd),
        rotationY: spec.facing,
        kind: 'building',
      })
    }
    pushCollider(0, H / 2, backZ + thick / 2, W / 2, H / 2, thick / 2)
    pushCollider(-W / 2 + thick / 2, H / 2, cz, thick / 2, H / 2, D / 2)
    pushCollider(W / 2 - thick / 2, H / 2, cz, thick / 2, H / 2, D / 2)
    pushCollider(-4.35, H / 2, frontZ - thick / 2, 2.65, H / 2, thick / 2)
    pushCollider(4.35, H / 2, frontZ - thick / 2, 2.65, H / 2, thick / 2)

    // Prominent Checkout Counter (CAISSE) + Glowing Register + Overhead Sign
    const { checkoutZone, safeZone } = plan
    addLocalBox(
      this.counterMat,
      checkoutZone.counterPos.lx,
      checkoutZone.counterPos.ly,
      checkoutZone.counterPos.lz,
      checkoutZone.counterSize.sx,
      checkoutZone.counterSize.sy,
      checkoutZone.counterSize.sz,
    )
    addLocalBox(
      this.registerMat,
      checkoutZone.registerPos.lx,
      checkoutZone.registerPos.ly,
      checkoutZone.registerPos.lz,
      checkoutZone.registerSize.sx,
      checkoutZone.registerSize.sy,
      checkoutZone.registerSize.sz,
    )
    addLocalBox(
      accentMat,
      checkoutZone.trimPos.lx,
      checkoutZone.trimPos.ly,
      checkoutZone.trimPos.lz,
      checkoutZone.trimSize.sx,
      checkoutZone.trimSize.sy,
      checkoutZone.trimSize.sz,
      false,
    )
    const caisseSign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.72), this.caisseSignMat)
    caisseSign.position.set(checkoutZone.signPos.lx, checkoutZone.signPos.ly, checkoutZone.signPos.lz)
    root.add(caisseSign)

    // Back-room steel safe (right-rear corner)
    addLocalBox(this.safeMat, safeZone.pos.lx, safeZone.pos.ly, safeZone.pos.lz, safeZone.size.sx, safeZone.size.sy, safeZone.size.sz)
    addLocalBox(accentMat, safeZone.trimPos.lx, safeZone.trimPos.ly, safeZone.trimPos.lz, 0.32, 0.14, 0.06, false)

    // Side-wall display shelving units along wide aisles
    for (const rack of plan.wallShelving) {
      addLocalBox(this.shelfWoodMat, rack.lx, rack.ly, rack.lz, rack.sx, rack.sy, rack.sz)
    }

    // Interactive product shelves & center pedestals mapped 1-to-1 to store retail items
    const toWorld = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(lx, ly, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.facing).add(root.position)

    const shelfSlots: StoreShelfSlotRuntime[] = plan.shelves.map((slot, idx) => {
      const pedH = slot.side === 'center' ? 0.9 : 0.86
      const pedX = slot.side === 'left' ? slot.lx - 0.52 : slot.side === 'right' ? slot.lx + 0.52 : slot.lx
      const pedestalMesh = addLocalBox(
        slot.side === 'center' ? this.counterMat : this.shelfWoodMat,
        pedX,
        pedH / 2,
        slot.lz,
        slot.side === 'center' ? 1.4 : 0.85,
        pedH,
        slot.side === 'center' ? 0.95 : 1.05,
      )
      const propColor = idx % 2 === 0 ? spec.accent : '#ffd66d'
      const propMat = new THREE.MeshStandardMaterial({
        color: propColor,
        emissive: propColor,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.35,
      })
      const propMesh = addLocalBox(propMat, slot.lx, slot.ly, slot.lz, 0.42, 0.36, 0.42, false)
      return {
        item: slot.item,
        worldPos: toWorld(slot.lx, slot.ly, slot.lz),
        propMesh,
        pedestalMesh,
      }
    })

    // Shootable CCTV Camera + Red LED in upper front-left corner
    const cctvMesh = addLocalBox(this.darkMetalMat, plan.cctvPos.lx, plan.cctvPos.ly, plan.cctvPos.lz, 0.38, 0.24, 0.55, false)
    const ledMat = new THREE.MeshBasicMaterial({ color: '#ff3248' })
    const cctvLedMesh = new THREE.Mesh(SHARED_CUBE, ledMat)
    cctvLedMesh.position.set(plan.cctvPos.lx, plan.cctvPos.ly + 0.03, plan.cctvPos.lz - 0.32)
    cctvLedMesh.scale.set(0.14, 0.14, 0.14)
    root.add(cctvLedMesh)

    // Optional smashable glass display cases (weapons, jewelry, pawn, luxury)
    const displayCaseMeshes: THREE.Mesh[] = []
    for (const dc of plan.displayCases) {
      addLocalBox(this.counterMat, dc.lx, dc.ly, dc.lz, dc.sx, dc.sy, dc.sz)
      const glass = addLocalBox(this.glassMat, dc.lx, dc.glassY, dc.lz, dc.glassSize[0], dc.glassSize[1], dc.glassSize[2], false)
      displayCaseMeshes.push(glass)
    }

    // Store Clerk NPC behind checkout counter
    const clerkGroup = new THREE.Group()
    clerkGroup.position.set(checkoutZone.clerkPos.lx, checkoutZone.clerkPos.ly, checkoutZone.clerkPos.lz)
    const clerkTorso = new THREE.Mesh(SHARED_CUBE, wallMat)
    clerkTorso.position.y = 1.18
    clerkTorso.scale.set(0.48, 0.7, 0.28)
    const clerkHead = new THREE.Mesh(SHARED_SPHERE, this.skinMat)
    clerkHead.position.y = 1.74
    const clerkLeftArm = new THREE.Group()
    clerkLeftArm.position.set(-0.32, 1.44, 0)
    const lArmM = new THREE.Mesh(SHARED_CYL, this.skinMat)
    lArmM.position.y = -0.26
    clerkLeftArm.add(lArmM)
    const clerkRightArm = new THREE.Group()
    clerkRightArm.position.set(0.32, 1.44, 0)
    const rArmM = new THREE.Mesh(SHARED_CYL, this.skinMat)
    rArmM.position.y = -0.26
    clerkRightArm.add(rArmM)
    clerkGroup.add(clerkTorso, clerkHead, clerkLeftArm, clerkRightArm)
    root.add(clerkGroup)

    // Optional Armed Security Guard
    let guardGroup: THREE.Group | null = null
    if (spec.hasGuard) {
      guardGroup = new THREE.Group()
      guardGroup.position.set(3.55, 0, -0.6)
      const gTorso = new THREE.Mesh(SHARED_CUBE, this.guardMat)
      gTorso.position.y = 1.18
      gTorso.scale.set(0.54, 0.76, 0.32)
      const gHead = new THREE.Mesh(SHARED_SPHERE, this.skinMat)
      gHead.position.y = 1.78
      const gCap = new THREE.Mesh(SHARED_CUBE, this.darkMetalMat)
      gCap.position.set(0, 1.96, 0.04)
      gCap.scale.set(0.36, 0.14, 0.4)
      guardGroup.add(gTorso, gHead, gCap)
      root.add(guardGroup)
    }

    // Sidewalk doorway beacon ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#74f3d8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    })
    const ringMesh = new THREE.Mesh(SHARED_RING, ringMat)
    ringMesh.rotation.x = -Math.PI / 2
    ringMesh.position.set(0, 0.14, frontZ + 1.15)
    root.add(ringMesh)

    this.scene.add(root)
    root.updateMatrixWorld(true)

    return {
      spec,
      root,
      worldCenter: root.position.clone(),
      registerWorldPos: toWorld(checkoutZone.registerPos.lx, 1.1, checkoutZone.registerPos.lz),
      safeWorldPos: toWorld(safeZone.interactPos.lx, safeZone.interactPos.ly, safeZone.interactPos.lz),
      cctvWorldPos: toWorld(plan.cctvPos.lx, plan.cctvPos.ly, plan.cctvPos.lz),
      cctvMesh,
      cctvLedMesh,
      cctvActive: true,
      displayCaseMeshes,
      shelfSlots,
      casesBroken: 0,
      clerkGroup,
      clerkLeftArm,
      clerkRightArm,
      guardGroup,
      guardDown: !spec.hasGuard,
      guardFireCooldown: 0.9,
      ringMesh,
      ringMat,
      holdupActive: false,
      intimidation: 0,
      registerProgress: 0,
      registerRobbed: false,
      safeProgress: 0,
      safeCracked: false,
      alarmTriggered: false,
      silentAlarmTimer: 0,
      robbedCooldown: 0,
    }
  }

  findNearestInteractable(pos: THREE.Vector3, maxDist = 5.4): StoreProximity | null {
    let best: StoreProximity | null = null
    let bestDist = Infinity
    for (const s of this.states) {
      const dx = pos.x - s.worldCenter.x
      const dz = pos.z - s.worldCenter.z
      const distCenter = Math.hypot(dx, dz)
      if (distCenter > 15) continue
      const c = Math.cos(-s.spec.facing)
      const sAng = Math.sin(-s.spec.facing)
      const lx = dx * c - dz * sAng
      const lz = dx * sAng + dz * c
      const isInside = Math.abs(lx) < 6.65 && lz > -7.65 && lz < 3.65
      const nearDoor = Math.abs(lx) < 3.1 && lz >= 2.2 && lz <= 6.2
      if (!isInside && !nearDoor && distCenter > maxDist) continue
      const nearCounter = Math.hypot(pos.x - s.registerWorldPos.x, pos.z - s.registerWorldPos.z) < 4.5
      const nearSafe = Math.hypot(pos.x - s.safeWorldPos.x, pos.z - s.safeWorldPos.z) < 3.1

      let nearShelfSlot: StoreShelfSlotRuntime | null = null
      let bestSlotDist = 2.55
      if (isInside && !nearCounter && !nearSafe) {
        for (const slot of s.shelfSlots) {
          const dSlot = Math.hypot(pos.x - slot.worldPos.x, pos.z - slot.worldPos.z)
          if (dSlot < bestSlotDist) {
            bestSlotDist = dSlot
            nearShelfSlot = slot
          }
        }
      }

      if (distCenter < bestDist) {
        bestDist = distCenter
        best = { store: s, isInside, nearCounter, nearSafe, nearShelfSlot, distance: distCenter }
      }
    }
    return best
  }

  /** Ray-checks active CCTV cameras & smashable glass display cases for gunplay interactivity. */
  shootTarget(origin: THREE.Vector3, direction: THREE.Vector3, maxRange = 40): {
    hitCctv: StoreRuntimeState | null
    smashedCaseStore: StoreRuntimeState | null
    lootGained: number
  } {
    const tmp = new THREE.Vector3()
    for (const s of this.states) {
      if (origin.distanceToSquared(s.worldCenter) > 48 * 48) continue
      if (s.cctvActive) {
        tmp.copy(s.cctvWorldPos).sub(origin)
        const proj = tmp.dot(direction)
        if (proj > 0 && proj < maxRange) {
          const perpSq = tmp.lengthSq() - proj * proj
          if (perpSq <= 0.45 * 0.45) {
            s.cctvActive = false
            s.cctvLedMesh.visible = false
            s.cctvMesh.rotation.z = 0.65
            return { hitCctv: s, smashedCaseStore: null, lootGained: 0 }
          }
        }
      }
      if (s.casesBroken < s.displayCaseMeshes.length) {
        const caseMesh = s.displayCaseMeshes[s.casesBroken]
        const worldPos = new THREE.Vector3()
        caseMesh.getWorldPosition(worldPos)
        tmp.copy(worldPos).sub(origin)
        const proj = tmp.dot(direction)
        if (proj > 0 && proj < maxRange) {
          const perpSq = tmp.lengthSq() - proj * proj
          if (perpSq <= 0.85 * 0.85) {
            caseMesh.material = this.brokenGlassMat
            caseMesh.scale.y = 0.14
            caseMesh.position.y = 0.96
            s.casesBroken += 1
            return { hitCctv: null, smashedCaseStore: s, lootGained: 380 }
          }
        }
      }
    }
    return { hitCctv: null, smashedCaseStore: null, lootGained: 0 }
  }

  startHoldup(store: StoreRuntimeState): boolean {
    if (store.robbedCooldown > 0) return false
    store.holdupActive = true
    store.intimidation = Math.max(store.intimidation, 48)
    store.silentAlarmTimer = store.spec.hasSilentAlarm && store.cctvActive ? 8.5 : 0
    return true
  }

  triggerSafeCrackStep(store: StoreRuntimeState, dt: number, boost = 1): { crackedNow: boolean; loot: number } {
    if (store.safeCracked) return { crackedNow: false, loot: 0 }
    store.safeProgress = Math.min(1, store.safeProgress + dt * 0.28 * boost)
    if (store.safeProgress >= 1) {
      store.safeCracked = true
      store.robbedCooldown = Math.max(store.robbedCooldown, 95)
      return { crackedNow: true, loot: store.spec.safeLoot }
    }
    return { crackedNow: false, loot: 0 }
  }

  getActiveHoldup(): StoreRuntimeState | null {
    return this.states.find(s => s.holdupActive) ?? null
  }

  getStatus(store: StoreRuntimeState): StoreStatus {
    return getStoreStatus(store)
  }

  getRemainingCooldown(store: StoreRuntimeState): number {
    return getCooldownRemaining(store)
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    opts: {
      aiming: boolean
      weaponHot: boolean
      partnerCovering: boolean
      bondBoost: number
      tattooCount: number
      conductTier: ConductTier
    },
  ): StoreStepEvent {
    this.time += dt
    const out: StoreStepEvent = { guardDamagePlayer: 0 }

    for (const s of this.states) {
      if (s.robbedCooldown > 0) {
        s.robbedCooldown = Math.max(0, s.robbedCooldown - dt)
        if (s.robbedCooldown === 0) {
          s.registerRobbed = false
          s.registerProgress = 0
          s.safeCracked = false
          s.safeProgress = 0
          s.alarmTriggered = false
          s.casesBroken = 0
          s.displayCaseMeshes.forEach(m => {
            m.material = this.glassMat
            m.scale.y = 0.52
            m.position.y = 1.15
          })
          s.cctvActive = true
          s.cctvMesh.rotation.z = 0
          if (s.guardGroup) {
            s.guardDown = false
            s.guardGroup.rotation.x = 0
          }
        }
      }

      if (s.cctvActive) {
        s.cctvLedMesh.visible = Math.floor(this.time * 2.2) % 2 === 0
      }

      const dist = Math.hypot(playerPos.x - s.worldCenter.x, playerPos.z - s.worldCenter.z)
      if (dist < 16) {
        s.shelfSlots.forEach((slot, idx) => {
          slot.propMesh.rotation.y += dt * 0.9
          slot.propMesh.position.y = 1.12 + Math.sin(this.time * 2.4 + idx) * 0.04
        })
      }

      const inRange = dist < 13.5

      if (s.holdupActive) {
        if (!inRange) {
          s.holdupActive = false
          out.holdupEnded = true
          continue
        }
        const tattooBonus = Math.min(14, opts.tattooCount * 4.5)
        const conductBonus = opts.conductTier === 'Violent' || opts.conductTier === 'Psycho' || opts.conductTier === 'Irredeemable' ? 12 : 4
        const rate = (opts.aiming ? 26 : opts.weaponHot ? 14 : -11) + (opts.partnerCovering ? 18 : 0) + (tattooBonus + conductBonus) * 0.35
        s.intimidation = THREE.MathUtils.clamp(s.intimidation + rate * dt, 0, 100)

        const targetArmX = s.alarmTriggered || s.intimidation > 78 ? -2.2 : -2.75
        const targetClerkY = s.alarmTriggered || s.intimidation > 78 ? -0.34 : 0
        s.clerkLeftArm.rotation.x = THREE.MathUtils.damp(s.clerkLeftArm.rotation.x, targetArmX, 8, dt)
        s.clerkRightArm.rotation.x = THREE.MathUtils.damp(s.clerkRightArm.rotation.x, targetArmX, 8, dt)
        s.clerkGroup.position.y = THREE.MathUtils.damp(s.clerkGroup.position.y, targetClerkY, 6, dt)

        if (s.spec.hasSilentAlarm && s.cctvActive && !s.alarmTriggered) {
          s.silentAlarmTimer -= dt * (s.intimidation > 75 ? 0.35 : 1.1)
          if (s.silentAlarmTimer <= 0) {
            s.alarmTriggered = true
            out.alarmTriggered = s.spec
            out.callout = `${s.spec.name}: SILENT ALARM TRIPPED!`
          }
        }

        if (!s.registerRobbed && s.intimidation >= 28) {
          const speed = (0.18 + (s.intimidation / 100) * 0.25) * (1 + opts.bondBoost) * (opts.partnerCovering ? 1.35 : 1)
          s.registerProgress = Math.min(1, s.registerProgress + dt * speed)
          if (s.registerProgress >= 1) {
            s.registerRobbed = true
            s.robbedCooldown = Math.max(s.robbedCooldown, 95)
            out.registerCleared = { spec: s.spec, cash: s.spec.registerReward }
          }
        }

        if (s.guardGroup && !s.guardDown) {
          const guardWorld = new THREE.Vector3()
          s.guardGroup.getWorldPosition(guardWorld)
          const lookAngle = Math.atan2(playerPos.x - guardWorld.x, playerPos.z - guardWorld.z) - s.spec.facing
          s.guardGroup.rotation.y = THREE.MathUtils.damp(s.guardGroup.rotation.y, lookAngle, 6, dt)
          if (s.alarmTriggered || s.intimidation < 40) {
            s.guardFireCooldown -= dt
            if (s.guardFireCooldown <= 0) {
              s.guardFireCooldown = 1.05
              out.guardDamagePlayer += 9
            }
          }
        }

        s.ringMat.color.set('#ff5c72')
      } else {
        const cowerY = s.alarmTriggered && s.robbedCooldown > 0 ? -0.25 : 0
        s.clerkLeftArm.rotation.x = THREE.MathUtils.damp(s.clerkLeftArm.rotation.x, 0, 6, dt)
        s.clerkRightArm.rotation.x = THREE.MathUtils.damp(s.clerkRightArm.rotation.x, 0, 6, dt)
        s.clerkGroup.position.y = THREE.MathUtils.damp(s.clerkGroup.position.y, cowerY, 5, dt)
        if (s.guardGroup && !s.guardDown) {
          s.guardGroup.position.z = -0.6 + Math.sin(this.time * 0.9 + s.spec.x * 0.1) * 1.15
        }
        s.ringMat.color.set(s.robbedCooldown > 0 ? '#6e7b86' : s.alarmTriggered ? '#ffb84d' : '#74f3d8')
      }
    }

    return out
  }

  neutralizeNearestGuard(pos: THREE.Vector3, maxDist = 11): boolean {
    for (const s of this.states) {
      if (!s.guardGroup || s.guardDown) continue
      const worldG = new THREE.Vector3()
      s.guardGroup.getWorldPosition(worldG)
      if (worldG.distanceTo(pos) <= maxDist) {
        s.guardDown = true
        s.guardGroup.rotation.x = -Math.PI / 2
        return true
      }
    }
    return false
  }
}
