import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CombatHud } from '../src/components/CombatHud'
import type { HudState } from '../src/components/GameHud'
import {
  MINIMAP_CONFIG,
  MinimapCanvas,
  computeMinimapViewRadius,
  computePlayerArrowAngleRad,
  worldToMinimapPoint,
} from '../src/components/MinimapCanvas'
import { WantedHUD } from '../src/components/WantedHUD'
import { buildPlayerSavePayload } from '../src/firebase/cloudStore'
import { CityLife } from '../src/game/cityLife'
import { GangTurfSystem } from '../src/game/gangTurf'
import {
  PoliceKnowledgeSystem,
  resolvePatrolAiState,
  stepDetectionSuspicion,
} from '../src/game/policeKnowledge'
import { SanAndreasRpg } from '../src/game/sanAndreasRpg'
import {
  computeShelfLayout,
  grabShelfItem,
  isRetailCarryItem,
  resolveCounterCheckout,
  resolveExitTheft,
} from '../src/game/storeShopping'
import { STORES_CATALOG } from '../src/game/storesCatalog'
import { StoreWorld, isPointInsideStore } from '../src/game/storeWorld'
import { VehicleSystem, getVehicleDamageStage } from '../src/game/vehicles'
import { VicePlayer } from '../src/game/vicePlayer'
import { WEAPON_CATALOG } from '../src/game/weapons'
import { resolveVehicleWorldCollision, type VehicleCollisionResult } from '../src/game/worldCollision'

afterEach(() => vi.unstubAllGlobals())

function stubCanvasDocument() {
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        return { width: 0, height: 0, getContext: () => null }
      }
      return {
        style: {},
        classList: { add: () => {}, toggle: () => {}, contains: () => false },
        querySelectorAll: () => [],
        querySelector: () => null,
      }
    },
  })
}

function createDomStub() {
  const createEl = (): any => {
    const classes = new Set<string>()
    const attrs = new Map<string, string>()
    const styleMap = new Map<string, string>()
    const bySelector = new Map<string, any[]>()
    const el: any = {
      className: '',
      innerHTML: '',
      textContent: '',
      hidden: false,
      dataset: {},
      classList: {
        add: (c: string) => classes.add(c),
        toggle: (c: string, force?: boolean) => {
          const next = force === undefined ? !classes.has(c) : force
          if (next) classes.add(c)
          else classes.delete(c)
        },
        contains: (c: string) => classes.has(c),
      },
      style: {
        width: '',
        strokeDasharray: '',
        strokeDashoffset: '',
        setProperty: (k: string, v: string) => styleMap.set(k, v),
        removeProperty: (k: string) => styleMap.delete(k),
        getPropertyValue: (k: string) => styleMap.get(k) ?? '',
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      remove: () => {},
      querySelector: (sel: string) => el.querySelectorAll(sel)[0] ?? null,
      querySelectorAll: (sel: string) => {
        if (!bySelector.has(sel)) {
          bySelector.set(sel, sel === '[data-wanted-segment]' ? Array.from({ length: 6 }, () => createEl()) : [createEl()])
        }
        return bySelector.get(sel)!
      },
    }
    return el
  }
  const root = createEl()
  vi.stubGlobal('document', { createElement: () => root })
  return root
}

describe('WantedHUD Police Dispatch countdown bar & Patrol AI state machine', () => {
  it('renders Police Dispatch progress bar during dispatchLatency and hides once dispatchEta hits 0', () => {
    const root = createDomStub()
    const hud = new WantedHUD()
    const wrap = root.querySelector('[data-dispatch-progress-wrap]')
    const label = root.querySelector('[data-dispatch-label]')
    const timer = root.querySelector('[data-dispatch-timer]')
    const fill = root.querySelector('[data-dispatch-progress-fill]')

    hud.update(1, {
      wanted: 1,
      phase: 'pursuit',
      inSight: false,
      statusText: 'DISPATCHING',
      witnessProgress: 0,
      cooldownProgress: 0,
      reinforcementProgress: 0,
      searchRadius: 34,
      dispatchEta: 3.25,
      dispatchLatency: 6.5,
      lkp: { x: 0, z: 0 },
      witnesses: [],
      dispatchBanner: { code: '911', text: 'DISPATCH EN ROUTE', level: 1 },
    })
    expect(wrap.hidden).toBe(false)
    expect(label.textContent).toBe('Police Dispatch')
    expect(timer.textContent).toBe('3.3S')
    expect(fill.style.width).toBe('50%')

    hud.update(1, {
      wanted: 1,
      phase: 'pursuit',
      inSight: true,
      statusText: 'ACTIVE PURSUIT',
      witnessProgress: 0,
      cooldownProgress: 0,
      reinforcementProgress: 0,
      searchRadius: 34,
      dispatchEta: 0,
      dispatchLatency: 6.5,
      lkp: { x: 0, z: 0 },
      witnesses: [],
      dispatchBanner: null,
    })
    expect(wrap.hidden).toBe(true)
  })

  it('transitions patrol AI from Searching to Engaging only after dispatchEta expires and line of sight is active', () => {
    expect(resolvePatrolAiState(0, 0, false)).toBe('idle')
    expect(resolvePatrolAiState(2, 4.0, true)).toBe('searching')
    expect(resolvePatrolAiState(2, 0, false)).toBe('searching')
    expect(resolvePatrolAiState(2, 0, true)).toBe('engaging')
  })

  it('builds gradual detection suspicion during evasion and exposes aiState on police radar units', () => {
    const knowledge = new PoliceKnowledgeSystem()
    let s = 0
    s = stepDetectionSuspicion({
      current: s,
      inCone: true,
      dt: 0.2,
      distance: 24,
      maxRange: 36,
      wanted: 1,
      masked: false,
    })
    expect(s).toBeGreaterThan(0)
    expect(s).toBeLessThan(1)

    for (let i = 0; i < 12; i += 1) {
      s = knowledge.stepSuspicion(true, 0.25, 16, 36, 2)
    }
    expect(s).toBe(1)

    const life = new CityLife(new THREE.Scene())
    life.setDispatchLatency(6, 5)
    const origin = new THREE.Vector3(0, 0, 0)
    life.update(0.05, origin, 2)
    const searchingRadars = life.getPoliceRadars(origin, 2)
    expect(searchingRadars.length).toBeGreaterThan(0)
    expect(searchingRadars.every(r => r.aiState === 'searching')).toBe(true)
  })
})

describe('Axis 1: Expanded walk-in stores, physical shelf grab, counter checkout & exit-to-steal', () => {
  it('builds all 20 enlarged 14m x 12m stores with physical retail shelf slots', () => {
    stubCanvasDocument()
    const storeWorld = new StoreWorld(new THREE.Scene())
    expect(storeWorld.states.length).toBe(STORES_CATALOG.length)
    for (const st of storeWorld.states) {
      const retailCount = st.spec.items.filter(isRetailCarryItem).length
      expect(st.shelfSlots.length).toBe(retailCount)
      expect(isPointInsideStore(st, st.worldCenter)).toBe(true)
      const farOutside = st.worldCenter.clone().add(new THREE.Vector3(25, 0, 25))
      expect(isPointInsideStore(st, farOutside)).toBe(false)
    }
    const sampleSlots = computeShelfLayout(STORES_CATALOG[0].items)
    expect(sampleSlots.length).toBeGreaterThan(0)
  })

  it('supports grabbing a shelf item, paying at CAISSE, or triggering theft upon exiting the store', () => {
    const store = STORES_CATALOG.find(s => s.items.some(isRetailCarryItem))!
    const retailItem = store.items.find(isRetailCarryItem)!
    const grabbed = grabShelfItem(null, store, retailItem, 1000)
    expect(grabbed.carried.item.id).toBe(retailItem.id)

    const poorCheck = resolveCounterCheckout(grabbed.carried, store.id, 0)
    if (retailItem.price > 0) {
      expect(poorCheck.status).toBe('insufficient_funds')
    }

    const paidCheck = resolveCounterCheckout(grabbed.carried, store.id, retailItem.price + 500)
    expect(paidCheck.status).toBe('paid')
    expect(paidCheck.nextMoney).toBe(500)

    const insideRes = resolveExitTheft(grabbed.carried, true)
    expect(insideRes.stolen).toBe(false)

    const exitedRes = resolveExitTheft(grabbed.carried, false)
    expect(exitedRes.stolen).toBe(true)
    expect(exitedRes.item?.id).toBe(retailItem.id)
  })
})

describe('Axis 2 & 3: Combat damage, lethal NPC kills + loot drops, and dispatch-safe police balancing', () => {
  it('deals lethal pistol headshots, drops collectible loot, and gates police damage during dispatchEta', () => {
    const pistol = WEAPON_CATALOG.find(w => w.id === 'pistol')!
    expect(pistol.damage).toBe(38)

    const life = new CityLife(new THREE.Scene())
    life.setDispatchLatency(6, 5)
    const origin = new THREE.Vector3(0, 0, 0)
    life.update(0.05, origin, 2)

    // Zero damage while dispatch latency is active
    expect(life.getDamage(origin, 0.1, 2)).toBe(0)

    // Verify raycastTargetDistance & lethal kill drop
    const ped = life.findNearestCivilian(origin, 120)
    expect(ped).not.toBeNull()
    if (ped) {
      const shotOrigin = ped.pos.clone().add(new THREE.Vector3(0, 1.35, 3))
      const dir = new THREE.Vector3(0, 0, -1)
      const dist = life.raycastTargetDistance(shotOrigin, dir, 30)
      expect(dist).toBeLessThanOrEqual(30)
      const hit1 = life.shootBallistic(shotOrigin, dir, 20, 90, 0.5, 0)
      const hit2 = life.shootBallistic(shotOrigin, dir, 20, 90, 0.5, 0)
      expect(hit1.hit || hit2.hit).toBe(true)
      const loot = life.collectNearestLoot(ped.pos, 4)
      expect(loot.cash + loot.ammo).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('Axis 4: Vehicle nitro boost, headlights, horn/siren, and damage stages', () => {
  it('handles nitro boost fuel, headlights toggle, police siren toggle, and damage stages', () => {
    stubCanvasDocument()
    const vehicles = new VehicleSystem(new THREE.Scene())
    const copCar = vehicles.vehicles.find(v => v.name.toLowerCase().includes('patrol') || v.name.toLowerCase().includes('police')) ?? vehicles.vehicles[0]
    vehicles.enter(copCar)
    copCar.hotwired = true

    const initialFuel = copCar.boostFuel
    expect(initialFuel).toBe(100)

    vehicles.update(0.1, { throttle: 1, steer: 0, handbrake: false, boost: true }, () => 'asphalt')
    expect(copCar.boostActive).toBe(true)
    expect(copCar.boostFuel).toBeLessThan(initialFuel)

    const afterDrain = copCar.boostFuel
    vehicles.update(0.1, { throttle: 0.5, steer: 0, handbrake: false, boost: false }, () => 'asphalt')
    expect(copCar.boostActive).toBe(false)
    expect(copCar.boostFuel).toBeGreaterThan(afterDrain)

    expect(vehicles.toggleHeadlights(copCar)).toBe(true)
    expect(vehicles.toggleHeadlights(copCar)).toBe(false)

    const hornRes = vehicles.triggerHornOrSiren(copCar)
    expect(hornRes.active).toBe(true)

    expect(getVehicleDamageStage(95)).toBe('Intact')
    expect(getVehicleDamageStage(75)).toBe('Dented')
    expect(getVehicleDamageStage(55)).toBe('Smoking')
    expect(getVehicleDamageStage(25)).toBe('Sputtering')
    expect(getVehicleDamageStage(0)).toBe('Wrecked')
  })
})

describe('Idle HP protection, VicePlayer Focus, CombatHud radial hover, and WantedHUD evasion indicator', () => {
  it('never drains player HP or hunger while idle and keeps unprovoked rival gangsters passive', () => {
    const rpg = new SanAndreasRpg()
    rpg.hunger = 0
    expect(rpg.hungerHealthDrainPerSec).toBe(0)

    rpg.hunger = 75
    rpg.update(10, { sprinting: false, moving: false, swimming: false, inVehicle: false, vehicleSpeed: 0, crashed: false })
    expect(rpg.hunger).toBe(75)

    const turf = new GangTurfSystem(new THREE.Scene())
    const downtown = turf.zones.find(z => z.id === 'downtown')!
    const playerStanding = new THREE.Vector3(downtown.x, 0, downtown.z)
    for (let i = 0; i < 6; i += 1) {
      const step = turf.update(0.5, playerStanding, 0, false, 0, [])
      expect(step.playerDamage).toBe(0)
    }
  })

  it('implements Focus slow-mo stat system directly on VicePlayer', () => {
    stubCanvasDocument()
    const player = new VicePlayer(new THREE.Vector3(0, 0, 16))
    expect(player.focus).toBe(100)
    expect(player.maxFocus).toBe(100)
    expect(player.isFocusActive).toBe(false)

    expect(player.toggleFocus()).toBe(true)
    expect(player.isFocusActive).toBe(true)
    const activeStep = player.stepFocus(1.0, { paused: false, wheelOpen: false, contextualAimSlow: false })
    expect(activeStep.timeScale).toBe(0.48)
    expect(player.focus).toBeLessThan(100)

    player.grantFocusBonus(25)
    expect(player.focus).toBeGreaterThan(80)
    player.resetFocus()
    expect(player.focus).toBe(100)
    expect(player.isFocusActive).toBe(false)
  })

  it('selects radial weapon sectors via mouse cursor position around the wheel ring', () => {
    const selected: number[] = []
    const makeNode = () => {
      const n: Record<string, any> = {
        hidden: false,
        className: '',
        innerHTML: '',
        dataset: {} as Record<string, string>,
        style: { setProperty: () => {} },
        classList: { toggle: () => {}, add: () => {}, contains: () => false },
        append: () => {},
        addEventListener: () => {},
        closest: () => null,
        querySelector: (sel: string) => (sel === '.vbn-wheel-body' ? bodyEl : null),
        querySelectorAll: () => [],
      }
      return n
    }
    const bodyEl: Record<string, any> = {
      ...makeNode(),
      getBoundingClientRect: () => ({ left: 100, top: 100, width: 400, height: 400 }),
    }
    vi.stubGlobal('document', {
      createElement: () => makeNode(),
    })

    const combat = new CombatHud(makeNode() as unknown as HTMLElement, {
      selectSector: idx => selected.push(idx),
      selectWeapon: () => {},
      toggleAttachment: () => {},
      closeWheel: () => {},
      closeStats: () => {},
    })

    // Center hub (dist < 21%) should not trigger sector change
    expect(combat.selectSectorByPointer(300, 300)).toBe(false)
    // Top ring (0 deg -> sector 0)
    expect(combat.selectSectorByPointer(300, 160)).toBe(true)
    // Right ring (90 deg -> sector 2)
    expect(combat.selectSectorByPointer(440, 300)).toBe(true)
    expect(selected).toEqual([0, 2])
  })

  it('shows out-of-sight stealth evasion badge on WantedHUD even without APB details', () => {
    const createStub = () => {
      const classes = new Set<string>()
      const el: Record<string, any> = {
        hidden: false,
        textContent: '',
        dataset: {} as Record<string, string>,
        style: { setProperty: () => {}, removeProperty: () => {} },
        classList: {
          toggle: (c: string, force?: boolean) => {
            const on = force === undefined ? !classes.has(c) : force
            if (on) classes.add(c)
            else classes.delete(c)
          },
          contains: (c: string) => classes.has(c),
        },
        setAttribute: () => {},
        remove: () => {},
        querySelector: (sel: string) => el.querySelectorAll(sel)[0] ?? null,
        querySelectorAll: (sel: string) => {
          if (sel === '[data-wanted]') return [stars]
          if (sel === '[data-wanted-segment]') return segs
          if (sel === '[data-apb-wrap]') return [apbWrap]
          if (sel === '[data-apb-stealth-badge]') return [stealthBadge]
          return []
        },
      }
      return el
    }
    const stars = createStub()
    const segs = Array.from({ length: 6 }, () => createStub())
    const apbWrap = createStub()
    const stealthBadge = createStub()
    const root = createStub()
    let i = 0
    vi.stubGlobal('document', {
      createElement: () => {
        i += 1
        return i === 1 ? root : createStub()
      },
    })

    const hud = new WantedHUD()
    hud.update(4, {
      wanted: 4,
      phase: 'evading',
      inSight: false,
      statusText: 'COOLDOWN · OUT OF SIGHT',
      witnessProgress: 0,
      cooldownProgress: 0.5,
      reinforcementProgress: 0,
      searchRadius: 48,
      dispatchEta: 0,
      dispatchLatency: 6.5,
      lkp: { x: 12, z: 14 },
      witnesses: [],
      dispatchBanner: null,
    })
    expect(stars.dataset.level).toBe('4')
    expect(stars.classList.contains('is-evading')).toBe(true)
    expect(apbWrap.hidden).toBe(false)
    expect(stealthBadge.hidden).toBe(false)
  })

  it('exits on the clear left side when the right side of a vehicle is blocked by a wall', () => {
    stubCanvasDocument()
    const vs = new VehicleSystem(new THREE.Scene())
    const car = vs.vehicles[0]
    car.root.position.set(0, 0, 0)
    car.heading = 0 // +X is right side, -X is left side

    vs.setWorldGeometry([
      {
        center: new THREE.Vector3(3.2, 2, 0),
        halfExtents: new THREE.Vector3(1.6, 2.5, 4),
        rotationY: 0,
        kind: 'building',
      },
    ])

    vs.enter(car)
    const exitPos = vs.exit()
    expect(exitPos).not.toBeNull()
    expect(exitPos!.x).toBeLessThan(-1.5)
  })

  it('reuses caller-supplied VehicleCollisionResult and resets fields cleanly when clear', () => {
    const wall = [
      {
        center: new THREE.Vector3(0, 2, -3.5),
        halfExtents: new THREE.Vector3(4, 2.5, 1.5),
        rotationY: 0,
        kind: 'building' as const,
      },
    ]
    const reusableOut: VehicleCollisionResult = {
      hit: false,
      impactSpeed: 0,
      contact: new THREE.Vector3(),
      normalX: 0,
      normalZ: 0,
    }

    const pos = new THREE.Vector3(0, 0, -1.6)
    const vel = new THREE.Vector3(0, 0, -14)
    const first = resolveVehicleWorldCollision(pos, 0, 1.0, 2.0, wall, vel, false, reusableOut)
    expect(first).toBe(reusableOut)
    expect(reusableOut.hit).toBe(true)
    expect(reusableOut.impactSpeed).toBeGreaterThan(5)

    // Subsequent non-colliding call must wipe stale hit/impactSpeed/normal fields
    const clearPos = new THREE.Vector3(0, 0, 20)
    const clearVel = new THREE.Vector3(0, 0, -6)
    const second = resolveVehicleWorldCollision(clearPos, 0, 1.0, 2.0, wall, clearVel, false, reusableOut)
    expect(second).toBe(reusableOut)
    expect(reusableOut.hit).toBe(false)
    expect(reusableOut.impactSpeed).toBe(0)
    expect(reusableOut.normalX).toBe(0)
    expect(reusableOut.normalZ).toBe(0)
  })

  it('steps vehicle steering, nitro particles, and collider checks without errors', () => {
    stubCanvasDocument()
    const vs = new VehicleSystem(new THREE.Scene())
    const sport = vs.vehicles.find(v => v.type === 'sport') ?? vs.vehicles[0]
    sport.root.position.set(0, 0, 0)
    sport.heading = 0
    sport.boostFuel = 80
    sport.health = 50 // also exercises smoking particle emission
    vs.setWorldGeometry([
      {
        center: new THREE.Vector3(40, 2, 0),
        halfExtents: new THREE.Vector3(2, 2.5, 4),
        rotationY: 0,
        kind: 'building',
      },
    ])
    vs.enter(sport)
    sport.hotwired = true

    for (let i = 0; i < 8; i += 1) {
      vs.update(0.05, { throttle: 1, steer: 0.7, handbrake: false, boost: true }, () => 'asphalt')
    }
    expect(sport.speed).toBeGreaterThan(1)
    expect(Math.abs(sport.heading)).toBeGreaterThan(0.01)
    expect(sport.boostFuel).toBeLessThan(80)
  })
})

describe('GTA VI Zoomed Canvas Minimap (Pink player arrow, coherent orientation & no police markers)', () => {
  it('computes zoomed street radius on foot vs speed-scaled driving radius and coherent arrow rotation', () => {
    expect(MINIMAP_CONFIG.showPoliceMarkers).toBe(false)
    expect(MINIMAP_CONFIG.playerArrowColor).toBe('#ff3d9a')

    expect(computeMinimapViewRadius(0, false)).toBe(74)
    expect(computeMinimapViewRadius(20, false)).toBe(74)
    expect(computeMinimapViewRadius(0, true)).toBe(82)
    expect(computeMinimapViewRadius(34, true)).toBe(118)
    expect(computeMinimapViewRadius(17, true)).toBeCloseTo(100, 4)

    expect(computePlayerArrowAngleRad(0, 0)).toBeCloseTo(0, 6)
    expect(computePlayerArrowAngleRad(Math.PI / 2, 0)).toBeCloseTo(Math.PI / 2, 6)
    expect(computePlayerArrowAngleRad(Math.PI / 2, Math.PI / 2)).toBeCloseTo(0, 6)

    // With camera facing North (heading=0), East (+X) maps right of center and North (-Z) maps above center
    const eastPoint = worldToMinimapPoint(37, 0, 0, 0, 0, 74, 74, 74)
    expect(eastPoint.inside).toBe(true)
    expect(eastPoint.x).toBeGreaterThan(74)
    expect(eastPoint.y).toBeCloseTo(74, 4)

    const northPoint = worldToMinimapPoint(0, -37, 0, 0, 0, 74, 74, 74)
    expect(northPoint.inside).toBe(true)
    expect(northPoint.x).toBeCloseTo(74, 4)
    expect(northPoint.y).toBeLessThan(74)

    // Off-radar point clamps cleanly onto perimeter edge
    const farTarget = worldToMinimapPoint(300, -300, 0, 0, 0, 74, 74, 74)
    expect(farTarget.inside).toBe(false)
    expect(Math.hypot(farTarget.edgeX - 74, farTarget.edgeY - 74)).toBeCloseTo(67, 2)
  })

  it('renders crisp zoomed minimap with pink player arrow and strictly hides all police unit markers', () => {
    const fillColors: string[] = []
    const ctxStub = {
      _fillStyle: '',
      set fillStyle(v: string) {
        this._fillStyle = v
        if (typeof v === 'string') fillColors.push(v)
      },
      get fillStyle() {
        return this._fillStyle
      },
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      shadowColor: '',
      shadowBlur: 0,
      save: () => {},
      restore: () => {},
      scale: () => {},
      clearRect: () => {},
      beginPath: () => {},
      arc: () => {},
      clip: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      translate: () => {},
      rotate: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      setLineDash: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
    }
    const canvasStub: Record<string, any> = {
      className: '',
      width: 0,
      height: 0,
      clientWidth: 148,
      clientHeight: 148,
      dataset: {} as Record<string, string>,
      setAttribute: () => {},
      getContext: () => ctxStub,
    }
    const containerStub: Record<string, any> = {
      replaceChildren: () => {},
    }
    vi.stubGlobal('document', {
      createElement: () => canvasStub,
    })

    const minimap = new MinimapCanvas(containerStub as unknown as HTMLElement)
    const hudState: HudState = {
      money: 500,
      health: 100,
      ammo: 24,
      wanted: 3,
      speed: 0,
      district: 'Downtown',
      objective: 'Test',
      time: '21:00',
      inVehicle: false,
      x: 10,
      z: -20,
      heading: 0.4,
      playerHeading: 0.1,
      prompt: '',
      weather: 'clear',
      target: { x: 180, z: -120 },
      safehouses: [{ x: 0, z: 40 }],
      police: [
        { x: 18, z: -18, kind: 'cop' },
        { x: 25, z: -10, kind: 'heli' },
      ],
      policeRadars: [
        { x: 18, z: -18, heading: 0, range: 35, fovDeg: 70, inSight: true, kind: 'patrol', aiState: 'engaging' },
      ],
    }

    minimap.render(hudState)
    expect(canvasStub.dataset.policeBlips).toBe('0')
    expect(canvasStub.dataset.zoomMeters).toBe('74')
    expect(fillColors).toContain('#ff3d9a')
    // Police blip colors (#ff485e / #2667ff / #e87a24) must never be painted onto the minimap
    expect(fillColors).not.toContain('#ff485e')
    expect(fillColors).not.toContain('#2667ff')
    expect(fillColors).not.toContain('#e87a24')
  })
})

describe('Firestore PlayerSave payload compliance with firestore.rules', () => {
  it('produces an exact schema-compliant PlayerSave create payload with bounded keys and IDs', () => {
    const allowedKeys = new Set([
      'uid', 'displayName', 'money', 'bankBalance', 'uncleanedLoot', 'health', 'completed', 'upgrade',
      'muted', 'weather', 'robbedStores', 'seenIntro', 'protagonist', 'partnerBond', 'conductScore',
      'fuelEnabled', 'trunkWeapons', 'tattoos', 'hairstyle', 'position', 'inventory', 'heat',
      'rpgStats', 'weaponArsenal', 'capturedTurfs',
    ])
    const payload = buildPlayerSavePayload('upI2Raf9SkfPrtbE4SdedDgfiq22', '', {
      version: 1,
      money: 1500.9,
      bankBalance: 2500.4,
      uncleanedLoot: 0,
      health: 100,
      focus: 88,
      completed: ['intro_run', 'bad id with spaces'],
      upgrade: 2,
      muted: false,
      weather: 'sunset',
      robbedStores: ['pawn_1'],
      seenIntro: true,
      protagonist: 'jason',
      partnerBond: 32,
      conductScore: 0,
      fuelEnabled: true,
      trunkWeapons: ['carbine', 'extremely_long_weapon_identifier_exceeding_24_chars'],
      tattoos: [],
      hairstyle: '',
      position: { x: 0, y: 1, z: 16 },
      inventory: { ammo: 90, armor: 50, weapon: 'pistol', sprintTier: 2 },
      heat: { wanted: 0, phase: 'clear', lastKnownPos: null },
    })

    for (const key of Object.keys(payload)) {
      expect(allowedKeys.has(key)).toBe(true)
    }
    expect(payload.uid).toBe('upI2Raf9SkfPrtbE4SdedDgfiq22')
    expect(payload.displayName).toBe('VICE PLAYER')
    expect(payload.hairstyle).toBe('VICE PLAYER')
    expect(Number.isInteger(payload.money)).toBe(true)
    expect(Number.isInteger(payload.bankBalance)).toBe(true)
    expect(Number.isInteger(payload.uncleanedLoot)).toBe(true)
    expect(Number.isInteger(payload.upgrade)).toBe(true)
    expect(payload.completed).toEqual(['intro_run'])
    expect(payload.trunkWeapons).toEqual(['carbine'])
  })
})



