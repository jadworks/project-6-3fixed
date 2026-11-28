import * as THREE from 'three'

export type ContractId =
  | 'intro'
  | 'race'
  | 'ocean_dash'
  | 'delivery'
  | 'hot_cargo'
  | 'cash_grab'
  | 'vip_theft'
  | 'street_cleanup'
  | 'turf_takedown'
  | 'most_wanted'
  | 'stunt'

export type MissionKind =
  | 'story'
  | 'race'
  | 'delivery'
  | 'heist'
  | 'theft'
  | 'elimination'
  | 'survival'
  | 'stunt'

export type MissionDifficulty = 'Easy' | 'Medium' | 'Hard'

export type ContractSpec = {
  id: ContractId
  number: string
  title: string
  tag: string
  category: MissionKind
  difficulty: MissionDifficulty
  description: string
  reward: number
  respect: number
  instructions: string[]
  points: [number, number][]
  drive?: boolean
  speed?: number
  timeLimitSec?: number
  fragileVehicle?: boolean
  startWanted?: number
  survivalSeconds?: number
  heistStageIndex?: number
  heistWanted?: number
  eliminationCount?: number
  startPoint: [number, number]
}

export type MissionHudTracker = {
  active: boolean
  id: ContractId | null
  title: string
  category: string
  difficulty: MissionDifficulty | null
  objective: string
  distanceM: number
  timeLeftSec: number | null
  progressText: string
  targetHpPct: number | null
  rewardCash: number
  rewardRespect: number
}

export type MissionOutcome = {
  status: 'completed' | 'failed'
  id: ContractId
  title: string
  reward: number
  respect: number
  seconds: number
  reason?: string
}

export type MissionUpdateContext = {
  vehicleHealth?: number
  wanted?: number
  playerDown?: boolean
  enemiesRemaining?: number
}

export const MISSIONS_CATALOG: ContractSpec[] = [
  {
    id: 'intro',
    number: '01',
    title: 'WELCOME TO VICE BAY',
    tag: 'THE INTRODUCTION',
    category: 'story',
    difficulty: 'Easy',
    description: 'Cross the neon strip and check in at Downtown Plaza.',
    reward: 2500,
    respect: 100,
    instructions: ['Head north to the neon strip', 'Reach the downtown plaza'],
    points: [[0, -65], [-55, -125]],
    startPoint: [-8, 0],
  },
  {
    id: 'race',
    number: '02',
    title: 'MIDNIGHT RUN',
    tag: 'STREET RACE',
    category: 'race',
    difficulty: 'Medium',
    description: 'Burn through three midnight avenue checkpoints in a fast car.',
    reward: 1800,
    respect: 150,
    instructions: ['Drive through the first checkpoint', 'Race to the waterfront', 'Finish at the strip'],
    points: [[0, -70], [0, 110], [0, 5]],
    drive: true,
    timeLimitSec: 95,
    startPoint: [0, -24],
  },
  {
    id: 'ocean_dash',
    number: '03',
    title: 'OCEAN DRIVE DASH',
    tag: 'TIME TRIAL',
    category: 'race',
    difficulty: 'Hard',
    description: 'High-speed coastal sprint down Ocean Drive against a tight 60s clock.',
    reward: 4200,
    respect: 240,
    instructions: ['Hit Ocean Drive North in a vehicle', 'Cut south past the Beach Strip', 'Sprint through Port Causeway', 'Cross the Boulevard finish line'],
    points: [[45, -80], [45, 0], [45, 80], [0, 80]],
    drive: true,
    timeLimitSec: 60,
    startPoint: [45, -40],
  },
  {
    id: 'delivery',
    number: '04',
    title: 'DOCKSIDE DELIVERY',
    tag: 'DELIVERY',
    category: 'delivery',
    difficulty: 'Easy',
    description: 'Collect a contraband crate at Port Vice and deliver it to Palm House.',
    reward: 1200,
    respect: 120,
    instructions: ['Collect the package at the port', 'Deliver it to Palm House'],
    points: [[-30, 140], [-105, 85]],
    startPoint: [-30, 140],
  },
  {
    id: 'hot_cargo',
    number: '05',
    title: 'HOT CARGO',
    tag: 'FRAGILE TRANSPORT',
    category: 'delivery',
    difficulty: 'Hard',
    description: 'Transport volatile cargo in a vehicle without wrecking it before time runs out.',
    reward: 4800,
    respect: 280,
    instructions: ['Pick up the fragile crate at Port Vice in a vehicle', 'Haul carefully past Downtown Junction', 'Deliver intact to the Wetlands safehouse'],
    points: [[0, 160], [-70, 0], [-160, 65]],
    drive: true,
    fragileVehicle: true,
    timeLimitSec: 80,
    startPoint: [0, 160],
  },
  {
    id: 'cash_grab',
    number: '06',
    title: 'CASH GRAB HEIST',
    tag: 'ARMORED HEIST',
    category: 'heist',
    difficulty: 'Medium',
    description: 'Hit Vice Bank Plaza, trigger a 3-star response, and escape back to Palm House.',
    reward: 4500,
    respect: 250,
    instructions: ['Breach the Vice Bank drop downtown', 'Break police pursuit and reach Palm House Safehouse'],
    points: [[-16, -145], [-105, 85]],
    heistStageIndex: 0,
    heistWanted: 3,
    timeLimitSec: 150,
    startPoint: [-16, -145],
  },
  {
    id: 'vip_theft',
    number: '07',
    title: 'VIP VEHICLE THEFT',
    tag: 'GRAND THEFT',
    category: 'theft',
    difficulty: 'Medium',
    description: 'Boost the exotic Sunset Sport off Ocean Drive and bring it intact to Port Pay ’n’ Spray.',
    reward: 3600,
    respect: 210,
    instructions: ['Reach the exotic Sunset Sport on Ocean Drive', 'Drive the boosted coupe intact to Port Pay ’n’ Spray'],
    points: [[44, 18], [38, 118]],
    drive: true,
    fragileVehicle: true,
    timeLimitSec: 110,
    startPoint: [44, 18],
  },
  {
    id: 'street_cleanup',
    number: '08',
    title: 'STREET CLEANUP',
    tag: 'ELIMINATION',
    category: 'elimination',
    difficulty: 'Medium',
    description: 'Eliminate 4 rival enforcers shaking down businesses near Little Palms.',
    reward: 3200,
    respect: 200,
    instructions: ['Move into Little Palms combat zone', 'Eliminate all rival enforcers'],
    points: [[-70, 22], [-70, 22]],
    eliminationCount: 4,
    timeLimitSec: 120,
    startPoint: [-70, 22],
  },
  {
    id: 'turf_takedown',
    number: '09',
    title: 'TURF TAKEDOWN',
    tag: 'SYNDICATE RAID',
    category: 'elimination',
    difficulty: 'Hard',
    description: 'Storm Port Vice docks and take out 5 armed cartel lieutenants.',
    reward: 5400,
    respect: 320,
    instructions: ['Infiltrate Port Vice container yard', 'Eliminate all 5 syndicate targets'],
    points: [[45, 160], [45, 160]],
    eliminationCount: 5,
    timeLimitSec: 135,
    startPoint: [45, 160],
  },
  {
    id: 'most_wanted',
    number: '10',
    title: 'MOST WANTED SURVIVAL',
    tag: 'HIGH HEAT SURVIVAL',
    category: 'survival',
    difficulty: 'Hard',
    description: 'Survive a relentless 4-star police lockdown for 45 seconds, then lose the heat.',
    reward: 6000,
    respect: 400,
    instructions: ['Survive the 4-star police lockdown', 'Escape police search zones until heat clears'],
    points: [[0, 16], [-105, 85]],
    startWanted: 4,
    survivalSeconds: 45,
    startPoint: [0, 16],
  },
  {
    id: 'stunt',
    number: '11',
    title: 'STUNT DRIVER',
    tag: 'STUNT JUMP',
    category: 'stunt',
    difficulty: 'Easy',
    description: 'Get behind the wheel and launch off the waterfront ramp at speed.',
    reward: 1500,
    respect: 130,
    instructions: ['Hit the waterfront ramp at speed'],
    points: [[28, 100]],
    drive: true,
    speed: 8,
    startPoint: [28, 100],
  },
]

const CONTRACTS: Record<ContractId, ContractSpec> = Object.fromEntries(
  MISSIONS_CATALOG.map(m => [m.id, m]),
) as Record<ContractId, ContractSpec>

export class MissionDirector {
  current: ContractId | null = null
  objective = 'Explore Vice Bay or press ESC to choose a contract'
  private stage = 0
  private readonly marker: THREE.Group
  private elapsed = 0
  private survivalRemaining = 0
  private lastVehicleHpPct: number | null = null
  private lastEnemiesRemaining: number | null = null
  private pendingOutcome: MissionOutcome | null = null
  private triggeredStageEvent = false

  constructor(private readonly scene: THREE.Scene) {
    this.marker = new THREE.Group()
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.3, .17, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffe35e }))
    ring.rotation.x = Math.PI / 2
    ring.position.y = .13
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(2.4, 3.1, 5, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd943, transparent: true, opacity: .17, side: THREE.DoubleSide, depthWrite: false }),
    )
    column.position.y = 2.5
    this.marker.add(ring, column)
    this.marker.visible = false
    this.scene.add(this.marker)
  }

  getSpec(id: ContractId | null = this.current): ContractSpec | null {
    return id ? CONTRACTS[id] ?? null : null
  }

  get stageIndex(): number {
    return this.stage
  }

  start(id: string): string | null {
    if (!(id in CONTRACTS)) return null
    const spec = CONTRACTS[id as ContractId]
    this.current = spec.id
    this.stage = 0
    this.elapsed = 0
    this.pendingOutcome = null
    this.triggeredStageEvent = false
    this.survivalRemaining = spec.survivalSeconds ?? 0
    this.lastVehicleHpPct = spec.fragileVehicle ? 100 : null
    this.lastEnemiesRemaining = spec.eliminationCount ?? null
    this.setTarget()
    return spec.title
  }

  cancel(reason = 'Mission aborted'): void {
    if (!this.current) return
    const spec = CONTRACTS[this.current]
    this.pendingOutcome = {
      status: 'failed',
      id: this.current,
      title: spec.title,
      reward: 0,
      respect: 0,
      seconds: this.elapsed,
      reason,
    }
    this.current = null
    this.marker.visible = false
    this.objective = 'Explore Vice Bay or press ESC to choose a contract'
  }

  consumeOutcome(): MissionOutcome | null {
    const out = this.pendingOutcome
    this.pendingOutcome = null
    return out
  }

  consumeStageTrigger(): { heistAlertWanted?: number; spawnEliminationWave?: ContractSpec } | null {
    if (!this.current || this.triggeredStageEvent) return null
    const spec = CONTRACTS[this.current]
    if (spec.category === 'heist' && this.stage === 1 && spec.heistWanted) {
      this.triggeredStageEvent = true
      return { heistAlertWanted: spec.heistWanted }
    }
    if (spec.category === 'elimination' && this.stage === 1) {
      this.triggeredStageEvent = true
      return { spawnEliminationWave: spec }
    }
    return null
  }

  private setTarget(): void {
    if (!this.current) return
    const mission = CONTRACTS[this.current]
    const point = mission.points[Math.min(this.stage, mission.points.length - 1)]
    this.marker.position.set(point[0], 0, point[1])
    this.marker.visible = mission.category !== 'survival' || this.stage > 0
    this.objective = mission.instructions[Math.min(this.stage, mission.instructions.length - 1)]
  }

  private failMission(reason: string): null {
    if (!this.current) return null
    const spec = CONTRACTS[this.current]
    this.pendingOutcome = {
      status: 'failed',
      id: this.current,
      title: spec.title,
      reward: 0,
      respect: 0,
      seconds: this.elapsed,
      reason,
    }
    this.current = null
    this.marker.visible = false
    this.objective = `Mission failed: ${reason}. Pick another contract in Pause.`
    return null
  }

  update(
    dt: number,
    position: THREE.Vector3,
    inVehicle: boolean,
    speed: number,
    stuntJump = false,
    ctx: MissionUpdateContext = {},
  ): { title: string; reward: number; respect: number; id: ContractId; seconds: number } | null {
    if (!this.current) return null
    this.elapsed += dt
    this.marker.rotation.y += dt * .6
    const mission = CONTRACTS[this.current]

    if (ctx.playerDown) {
      return this.failMission('Wasted / Busted during contract')
    }

    if (mission.timeLimitSec !== undefined && this.elapsed >= mission.timeLimitSec) {
      return this.failMission('Time limit expired')
    }

    if (mission.fragileVehicle && inVehicle && ctx.vehicleHealth !== undefined) {
      this.lastVehicleHpPct = Math.max(0, Math.min(100, ctx.vehicleHealth))
      if (this.lastVehicleHpPct <= 0) {
        return this.failMission('Contract vehicle destroyed')
      }
    }

    // Survival mission flow: stage 0 survive countdown -> stage 1 lose heat to 0 stars
    if (mission.category === 'survival') {
      if (this.stage === 0) {
        this.survivalRemaining = Math.max(0, this.survivalRemaining - dt)
        this.objective = `${mission.instructions[0]} (${Math.ceil(this.survivalRemaining)}s)`
        if (this.survivalRemaining > 0) return null
        this.stage = 1
        this.setTarget()
        return null
      }
      if ((ctx.wanted ?? 0) > 0) return null
      return this.completeCurrent(mission)
    }

    // Elimination mission flow: stage 0 reach combat zone -> stage 1 defeat spawned targets
    if (mission.category === 'elimination' && this.stage === 1) {
      const rem = ctx.enemiesRemaining ?? this.lastEnemiesRemaining ?? 0
      this.lastEnemiesRemaining = rem
      this.marker.visible = false
      this.objective = `${mission.instructions[1]} (${rem} left)`
      if (rem > 0) return null
      return this.completeCurrent(mission)
    }

    const target = mission.points[this.stage]
    const needVehicle = Boolean(mission.drive) && (mission.id !== 'vip_theft' || this.stage > 0)
    if (
      Math.hypot(position.x - target[0], position.z - target[1]) > 6
      || (needVehicle && !inVehicle)
      || (mission.speed && (Math.abs(speed) < mission.speed || !stuntJump))
    ) {
      return null
    }

    this.stage += 1
    this.triggeredStageEvent = false
    if (this.stage < mission.points.length) {
      this.setTarget()
      return null
    }
    return this.completeCurrent(mission)
  }

  private completeCurrent(mission: ContractSpec): { title: string; reward: number; respect: number; id: ContractId; seconds: number } {
    const result = {
      title: mission.title,
      reward: mission.reward,
      respect: mission.respect,
      id: mission.id,
      seconds: this.elapsed,
    }
    this.pendingOutcome = {
      status: 'completed',
      ...result,
    }
    this.current = null
    this.marker.visible = false
    this.lastVehicleHpPct = null
    this.lastEnemiesRemaining = null
    this.objective = 'Contract complete. Choose another in the pause menu.'
    return result
  }

  getHudTracker(playerPos: THREE.Vector3): MissionHudTracker {
    if (!this.current) {
      return {
        active: false,
        id: null,
        title: '',
        category: '',
        difficulty: null,
        objective: this.objective,
        distanceM: 0,
        timeLeftSec: null,
        progressText: '',
        targetHpPct: null,
        rewardCash: 0,
        rewardRespect: 0,
      }
    }
    const spec = CONTRACTS[this.current]
    const dist = this.marker.visible ? Math.round(Math.hypot(playerPos.x - this.marker.position.x, playerPos.z - this.marker.position.z)) : 0
    const timeLeftSec = spec.category === 'survival' && this.stage === 0
      ? Math.max(0, this.survivalRemaining)
      : spec.timeLimitSec !== undefined
        ? Math.max(0, spec.timeLimitSec - this.elapsed)
        : null
    let progressText = `${Math.min(this.stage + 1, spec.points.length)}/${spec.points.length}`
    if (spec.category === 'elimination' && this.stage === 1 && this.lastEnemiesRemaining !== null) {
      progressText = `${(spec.eliminationCount ?? 0) - this.lastEnemiesRemaining}/${spec.eliminationCount ?? 0} ELIMINATED`
    } else if (spec.category === 'survival') {
      progressText = this.stage === 0 ? 'SURVIVE LOCKDOWN' : 'ESCAPE PURSUIT'
    }
    return {
      active: true,
      id: spec.id,
      title: spec.title,
      category: spec.tag,
      difficulty: spec.difficulty,
      objective: this.objective,
      distanceM: dist,
      timeLeftSec,
      progressText,
      targetHpPct: spec.fragileVehicle ? this.lastVehicleHpPct : null,
      rewardCash: spec.reward,
      rewardRespect: spec.respect,
    }
  }

  getAvailableMarkers(completedIds: string[]): Array<{ id: ContractId; title: string; tag: string; x: number; z: number; completed: boolean }> {
    const doneSet = new Set(completedIds)
    return MISSIONS_CATALOG.map(m => ({
      id: m.id,
      title: m.title,
      tag: m.tag,
      x: m.startPoint[0],
      z: m.startPoint[1],
      completed: doneSet.has(m.id),
    }))
  }

  get target(): THREE.Vector3 | null {
    return this.current && this.marker.visible ? this.marker.position : null
  }
}
