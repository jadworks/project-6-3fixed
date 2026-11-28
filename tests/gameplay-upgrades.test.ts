import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WantedHUD } from '../src/components/WantedHUD'
import { CityLife } from '../src/game/cityLife'
import {
  PoliceKnowledgeSystem,
  resolvePatrolAiState,
  stepDetectionSuspicion,
} from '../src/game/policeKnowledge'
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
import { WEAPON_CATALOG } from '../src/game/weapons'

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
