import type { HudState } from './GameHud'

export const MINIMAP_CONFIG = {
  baseRadiusMeters: 74,
  minDriveRadiusMeters: 82,
  maxDriveRadiusMeters: 118,
  playerArrowColor: '#ff3d9a',
  playerArrowGlow: 'rgba(255, 61, 154, 0.55)',
  showPoliceMarkers: false,
} as const

export const MINIMAP_LONG_STREETS = [
  { x: 0, width: 20 },
  { x: -70, width: 14 },
  { x: -130, width: 12 },
  { x: -205, width: 12 },
  { x: -280, width: 10 },
  { x: 45, width: 10 },
] as const

export const MINIMAP_CROSS_STREETS = [-320, -240, -160, -80, 0, 80, 160, 240, 320] as const

const STORE_CATEGORY_COLORS: Record<string, string> = {
  weapons: '#ff5b76',
  finance: '#6df2b0',
  food: '#ffd66d',
  auto: '#ffa84c',
  fashion: '#d685ff',
}

export type MinimapProjection = {
  x: number
  y: number
  edgeX: number
  edgeY: number
  distancePx: number
  inside: boolean
}

export function computeMinimapViewRadius(speed: number, inVehicle: boolean): number {
  if (!inVehicle) return MINIMAP_CONFIG.baseRadiusMeters
  const speedRatio = Math.max(0, Math.min(1, Math.abs(Number.isFinite(speed) ? speed : 0) / 34))
  return (
    MINIMAP_CONFIG.minDriveRadiusMeters +
    (MINIMAP_CONFIG.maxDriveRadiusMeters - MINIMAP_CONFIG.minDriveRadiusMeters) * speedRatio
  )
}

export function computePlayerArrowAngleRad(cameraHeadingRad: number, playerHeadingRad: number): number {
  const diff = cameraHeadingRad - playerHeadingRad
  return Math.atan2(Math.sin(diff), Math.cos(diff))
}

export function worldToMinimapPoint(
  worldX: number,
  worldZ: number,
  playerX: number,
  playerZ: number,
  cameraHeadingRad: number,
  centerPx: number,
  radiusPx: number,
  viewRadiusMeters: number,
  out: MinimapProjection = { x: 0, y: 0, edgeX: 0, edgeY: 0, distancePx: 0, inside: true },
): MinimapProjection {
  const dx = worldX - playerX
  const dz = worldZ - playerZ
  const c = Math.cos(cameraHeadingRad)
  const s = Math.sin(cameraHeadingRad)
  const rx = dx * c - dz * s
  const ry = dx * s + dz * c
  const scale = radiusPx / Math.max(1, viewRadiusMeters)
  const ox = rx * scale
  const oy = ry * scale
  const distPx = Math.hypot(ox, oy)
  const maxEdge = Math.max(8, radiusPx - 7)
  const inside = distPx <= maxEdge
  const clampedScale = distPx > 1e-4 ? maxEdge / distPx : 0
  out.x = centerPx + ox
  out.y = centerPx + oy
  out.edgeX = inside ? out.x : centerPx + ox * clampedScale
  out.edgeY = inside ? out.y : centerPx + oy * clampedScale
  out.distancePx = distPx
  out.inside = inside
  return out
}

export class MinimapCanvas {
  private readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D | null = null
  private smoothRadiusMeters = MINIMAP_CONFIG.baseRadiusMeters
  private backingW = 0
  private backingH = 0
  private backingDpr = 1
  private readonly projA: MinimapProjection = { x: 0, y: 0, edgeX: 0, edgeY: 0, distancePx: 0, inside: true }

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'vbn-minimap-canvas'
    this.canvas.setAttribute('aria-label', 'GTA VI tactical minimap')
    this.canvas.dataset.policeBlips = '0'
    container.replaceChildren(this.canvas)
  }

  render(state: HudState): void {
    const pxW = Math.max(64, Math.round(this.canvas.clientWidth || 148))
    const pxH = Math.max(64, Math.round(this.canvas.clientHeight || 148))
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1
    if (this.backingW !== pxW || this.backingH !== pxH || this.backingDpr !== dpr) {
      this.backingW = pxW
      this.backingH = pxH
      this.backingDpr = dpr
      this.canvas.width = Math.round(pxW * dpr)
      this.canvas.height = Math.round(pxH * dpr)
    }

    if (!this.ctx) {
      this.ctx = this.canvas.getContext('2d')
    }
    const ctx = this.ctx
    if (!ctx) return

    const playerX = Number.isFinite(state.x) ? state.x : 0
    const playerZ = Number.isFinite(state.z) ? state.z : 0
    const camHeading = Number.isFinite(state.heading) ? state.heading : 0
    const playerHeading = Number.isFinite(state.playerHeading) ? state.playerHeading! : camHeading
    const targetRadiusMeters = computeMinimapViewRadius(state.speed, state.inVehicle)
    this.smoothRadiusMeters += (targetRadiusMeters - this.smoothRadiusMeters) * 0.16

    const radiusPx = Math.min(pxW, pxH) * 0.5
    const cx = pxW * 0.5
    const cy = pxH * 0.5
    const scale = radiusPx / this.smoothRadiusMeters

    this.canvas.dataset.zoomMeters = String(Math.round(this.smoothRadiusMeters))
    this.canvas.dataset.policeBlips = '0'

    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, pxW, pxH)

    // Circular radar clip
    ctx.beginPath()
    ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2)
    ctx.clip()

    // Base dark urban slate terrain
    ctx.fillStyle = '#0e1722'
    ctx.fillRect(0, 0, pxW, pxH)

    // World-space rotated layer centered at player position
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(camHeading)
    ctx.scale(scale, scale)
    ctx.translate(-playerX, -playerZ)

    const visRange = this.smoothRadiusMeters * 1.65
    const minX = playerX - visRange
    const maxX = playerX + visRange
    const minZ = playerZ - visRange
    const maxZ = playerZ + visRange

    // Wetlands grass zone (x < -145)
    if (minX < -145) {
      ctx.fillStyle = '#142722'
      ctx.fillRect(Math.max(-420, minX), Math.max(-420, minZ), Math.min(-145, maxX) - Math.max(-420, minX), Math.min(420, maxZ) - Math.max(-420, minZ))
    }

    // Vice Beach sand strip (x: 55..85, z: -380..110)
    if (maxX > 55 && minX < 85 && minZ < 110) {
      ctx.fillStyle = '#332e23'
      ctx.fillRect(55, Math.max(-400, minZ), 30, Math.min(110, maxZ) - Math.max(-400, minZ))
    }

    // Port Vice asphalt apron (x: 55..85, z: 110..380)
    if (maxX > 55 && minX < 85 && maxZ > 110) {
      ctx.fillStyle = '#1b2633'
      ctx.fillRect(55, Math.max(110, minZ), 30, Math.min(400, maxZ) - Math.max(110, minZ))
    }

    // Atlantic Ocean (x > 85)
    if (maxX > 85) {
      ctx.fillStyle = '#0b2b42'
      ctx.fillRect(85, minZ, maxX - 85, maxZ - minZ)
      ctx.strokeStyle = 'rgba(86, 204, 242, 0.55)'
      ctx.lineWidth = Math.max(1.2, 1.8 / scale)
      ctx.beginPath()
      ctx.moveTo(85, Math.max(-400, minZ))
      ctx.lineTo(85, Math.min(400, maxZ))
      ctx.stroke()
    }

    // City building blocks between streets for crisp GTA VI silhouette
    ctx.fillStyle = '#182433'
    ctx.strokeStyle = '#25364a'
    ctx.lineWidth = Math.max(0.8, 1.1 / scale)
    const longIntervals: Array<[number, number]> = [
      [-270, -214],
      [-196, -139],
      [-121, -80],
      [-60, -13],
      [13, 37],
    ]
    for (let zi = 0; zi < MINIMAP_CROSS_STREETS.length - 1; zi += 1) {
      const bz0 = MINIMAP_CROSS_STREETS[zi] + 10
      const bz1 = MINIMAP_CROSS_STREETS[zi + 1] - 10
      if (bz1 < minZ || bz0 > maxZ) continue
      for (let xi = 0; xi < longIntervals.length; xi += 1) {
        const [bx0, bx1] = longIntervals[xi]
        if (bx1 < minX || bx0 > maxX) continue
        ctx.fillRect(bx0, bz0, bx1 - bx0, bz1 - bz0)
        ctx.strokeRect(bx0, bz0, bx1 - bx0, bz1 - bz0)
      }
    }

    // Gang territory zones (subtle translucent circles)
    const zones = state.gangZones ?? []
    for (let i = 0; i < zones.length; i += 1) {
      const gz = zones[i]
      if (Math.abs(gz.x - playerX) > visRange + gz.radius || Math.abs(gz.z - playerZ) > visRange + gz.radius) continue
      ctx.save()
      ctx.globalAlpha = gz.warActive ? 0.28 : 0.14
      ctx.fillStyle = gz.color
      ctx.beginPath()
      ctx.arc(gz.x, gz.z, gz.radius, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = gz.warActive ? 0.72 : 0.32
      ctx.strokeStyle = gz.color
      ctx.lineWidth = Math.max(1.2, 1.6 / scale)
      ctx.stroke()
      ctx.restore()
    }

    // Cross streets (East-West)
    ctx.fillStyle = '#364454'
    for (let i = 0; i < MINIMAP_CROSS_STREETS.length; i += 1) {
      const sz = MINIMAP_CROSS_STREETS[i]
      if (sz + 9 < minZ || sz - 9 > maxZ) continue
      const sx0 = Math.max(-385, minX)
      const sx1 = Math.min(55, maxX)
      if (sx1 > sx0) ctx.fillRect(sx0, sz - 7, sx1 - sx0, 14)
    }

    // Longitudinal streets (North-South)
    for (let i = 0; i < MINIMAP_LONG_STREETS.length; i += 1) {
      const st = MINIMAP_LONG_STREETS[i]
      if (st.x + st.width < minX || st.x - st.width > maxX) continue
      const sz0 = Math.max(-385, minZ)
      const sz1 = Math.min(385, maxZ)
      if (sz1 > sz0) ctx.fillRect(st.x - st.width * 0.5, sz0, st.width, sz1 - sz0)
    }

    // Subtle road curbs & Vice Boulevard yellow centerline
    ctx.strokeStyle = 'rgba(214, 228, 240, 0.24)'
    ctx.lineWidth = Math.max(0.7, 0.9 / scale)
    for (let i = 0; i < MINIMAP_LONG_STREETS.length; i += 1) {
      const st = MINIMAP_LONG_STREETS[i]
      if (st.x + st.width < minX || st.x - st.width > maxX) continue
      const sz0 = Math.max(-380, minZ)
      const sz1 = Math.min(380, maxZ)
      ctx.beginPath()
      ctx.moveTo(st.x - st.width * 0.5, sz0)
      ctx.lineTo(st.x - st.width * 0.5, sz1)
      ctx.moveTo(st.x + st.width * 0.5, sz0)
      ctx.lineTo(st.x + st.width * 0.5, sz1)
      ctx.stroke()
    }
    if (minX <= 1 && maxX >= -1) {
      ctx.save()
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)'
      ctx.lineWidth = Math.max(0.9, 1.2 / scale)
      ctx.setLineDash([4.5, 4.5])
      ctx.beginPath()
      ctx.moveTo(0, Math.max(-380, minZ))
      ctx.lineTo(0, Math.min(380, maxZ))
      ctx.stroke()
      ctx.restore()
    }

    // General LKP search radius when evading (NEVER shows individual police positions/icons)
    const heat = state.heat
    if (heat && heat.wanted > 0 && heat.lkp) {
      ctx.save()
      ctx.strokeStyle = heat.inSight ? 'rgba(251, 191, 36, 0.72)' : 'rgba(248, 113, 113, 0.78)'
      ctx.fillStyle = heat.inSight ? 'rgba(239, 68, 68, 0.14)' : 'rgba(239, 68, 68, 0.1)'
      ctx.lineWidth = Math.max(1.2, 1.8 / scale)
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.arc(heat.lkp.x, heat.lkp.z, Math.max(14, heat.searchRadius), 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    // GPS Route line to active mission target or custom waypoint
    const navTarget = state.target ?? state.customWaypoint ?? null
    if (navTarget) {
      ctx.save()
      ctx.strokeStyle = state.target ? '#facc15' : '#e879f9'
      ctx.lineWidth = Math.max(2.2, 2.8 / scale)
      ctx.lineCap = 'round'
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.moveTo(playerX, playerZ)
      ctx.lineTo(navTarget.x, navTarget.z)
      ctx.stroke()
      ctx.restore()
    }

    ctx.restore() // Back to crisp screen-pixel space inside circular radar

    // Screen-space POIs (always upright & razor sharp, zero CSS zoom distortion)
    // 1. Hot crime zones
    const hotZones = state.hotZones ?? []
    for (let i = 0; i < hotZones.length; i += 1) {
      const hz = hotZones[i]
      const p = worldToMinimapPoint(hz.x, hz.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      if (!p.inside) continue
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 86, 108, 0.85)'
      ctx.fillStyle = 'rgba(255, 66, 88, 0.2)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(p.x, p.y, Math.max(6, Math.min(18, hz.radius * scale)), 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    // 2. Nearby stores
    const filterCat = state.activeStoreCategory ?? 'all'
    const stores = state.stores ?? []
    for (let i = 0; i < stores.length; i += 1) {
      const st = stores[i]
      if (filterCat !== 'all' && st.category !== filterCat) continue
      const p = worldToMinimapPoint(st.x, st.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      if (!p.inside) continue
      ctx.save()
      ctx.globalAlpha = st.robbed || (st.cooldownSec ?? 0) > 0 ? 0.42 : 0.95
      ctx.fillStyle = STORE_CATEGORY_COLORS[st.category] ?? '#77e6e7'
      ctx.strokeStyle = '#090d14'
      ctx.lineWidth = 1.1
      ctx.fillRect(p.x - 2.7, p.y - 2.7, 5.4, 5.4)
      ctx.strokeRect(p.x - 2.7, p.y - 2.7, 5.4, 5.4)
      ctx.restore()
    }

    // 3. Safehouses
    for (let i = 0; i < state.safehouses.length; i += 1) {
      const sh = state.safehouses[i]
      const p = worldToMinimapPoint(sh.x, sh.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      const px = p.inside ? p.x : p.edgeX
      const py = p.inside ? p.y : p.edgeY
      ctx.save()
      ctx.globalAlpha = p.inside ? 1 : 0.65
      ctx.fillStyle = '#77e6e7'
      ctx.strokeStyle = '#091018'
      ctx.lineWidth = 1.2
      ctx.fillRect(px - 3.2, py - 3.2, 6.4, 6.4)
      ctx.strokeRect(px - 3.2, py - 3.2, 6.4, 6.4)
      ctx.restore()
    }

    // 4. Mission pins
    const missionPins = state.missionMarkers ?? []
    for (let i = 0; i < missionPins.length; i += 1) {
      const pin = missionPins[i]
      const p = worldToMinimapPoint(pin.x, pin.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      if (!p.inside) continue
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = pin.completed ? '#4ade80' : '#fbbf24'
      ctx.strokeStyle = '#091018'
      ctx.lineWidth = 1.2
      ctx.globalAlpha = pin.completed ? 0.68 : 0.95
      ctx.fillRect(-3, -3, 6, 6)
      ctx.strokeRect(-3, -3, 6, 6)
      ctx.restore()
    }

    // 5. Allied homies & gang rivals (non-police)
    const homies = state.homieBlips ?? []
    for (let i = 0; i < homies.length; i += 1) {
      const h = homies[i]
      const p = worldToMinimapPoint(h.x, h.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      if (!p.inside) continue
      ctx.fillStyle = '#4af3e5'
      ctx.strokeStyle = '#091018'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(p.x, p.y, h.recruited ? 3.2 : 2.3, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    const rivals = state.rivalBlips ?? []
    for (let i = 0; i < rivals.length; i += 1) {
      const r = rivals[i]
      const p = worldToMinimapPoint(r.x, r.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      if (!p.inside) continue
      ctx.fillStyle = r.color
      ctx.strokeStyle = '#120d14'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    // 6. Active witnesses (amber alert dot) — NEVER police units/patrol cones
    const witnesses = state.heat?.witnesses ?? []
    for (let i = 0; i < witnesses.length; i += 1) {
      const w = witnesses[i]
      const p = worldToMinimapPoint(w.x, w.z, playerX, playerZ, camHeading, cx, radiusPx, this.smoothRadiusMeters, this.projA)
      if (!p.inside) continue
      ctx.fillStyle = '#f6d66d'
      ctx.strokeStyle = '#091018'
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    // 7. Custom Waypoint (edge-clamped when off-radar)
    if (state.customWaypoint) {
      const p = worldToMinimapPoint(
        state.customWaypoint.x,
        state.customWaypoint.z,
        playerX,
        playerZ,
        camHeading,
        cx,
        radiusPx,
        this.smoothRadiusMeters,
        this.projA,
      )
      const wx = p.inside ? p.x : p.edgeX
      const wy = p.inside ? p.y : p.edgeY
      ctx.save()
      ctx.fillStyle = '#d946ef'
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(wx, wy, p.inside ? 4.4 : 3.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    // 8. Active Mission Objective Target (edge-clamped when off-radar)
    if (state.target) {
      const p = worldToMinimapPoint(
        state.target.x,
        state.target.z,
        playerX,
        playerZ,
        camHeading,
        cx,
        radiusPx,
        this.smoothRadiusMeters,
        this.projA,
      )
      const tx = p.inside ? p.x : p.edgeX
      const ty = p.inside ? p.y : p.edgeY
      ctx.save()
      ctx.translate(tx, ty)
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = '#facc15'
      ctx.strokeStyle = '#18140d'
      ctx.lineWidth = 1.5
      const size = p.inside ? 4.8 : 4.1
      ctx.fillRect(-size, -size, size * 2, size * 2)
      ctx.strokeRect(-size, -size, size * 2, size * 2)
      ctx.restore()
    }

    // 9. Centered GTA VI Pink Player Arrow (direction & look)
    const arrowAngle = computePlayerArrowAngleRad(camHeading, playerHeading)
    const arrowScale = Math.max(0.74, Math.min(1.12, radiusPx / 74))

    // Subtle camera forward sight cone
    ctx.save()
    const fovGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, radiusPx * 0.54)
    fovGrad.addColorStop(0, 'rgba(255, 61, 154, 0.22)')
    fovGrad.addColorStop(1, 'rgba(255, 61, 154, 0)')
    ctx.fillStyle = fovGrad
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, radiusPx * 0.54, -Math.PI / 2 - 0.36, -Math.PI / 2 + 0.36)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // Crisp hot-pink arrow with dark contrast outline
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(arrowAngle)
    ctx.scale(arrowScale, arrowScale)
    ctx.shadowColor = MINIMAP_CONFIG.playerArrowGlow
    ctx.shadowBlur = 6
    ctx.beginPath()
    ctx.moveTo(0, -9.2)
    ctx.lineTo(6.6, 6.8)
    ctx.lineTo(0, 3.3)
    ctx.lineTo(-6.6, 6.8)
    ctx.closePath()
    ctx.fillStyle = MINIMAP_CONFIG.playerArrowColor
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.lineWidth = 1.7
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#080c14'
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, -6.5)
    ctx.lineTo(3.4, 3.2)
    ctx.lineTo(0, 1.4)
    ctx.lineTo(-3.4, 3.2)
    ctx.closePath()
    ctx.fillStyle = '#ff85c0'
    ctx.fill()
    ctx.restore()

    // Subtle perimeter vignette ring for depth
    const rimGrad = ctx.createRadialGradient(cx, cy, radiusPx * 0.72, cx, cy, radiusPx)
    rimGrad.addColorStop(0, 'rgba(6, 10, 18, 0)')
    rimGrad.addColorStop(1, 'rgba(4, 8, 14, 0.42)')
    ctx.fillStyle = rimGrad
    ctx.fillRect(0, 0, pxW, pxH)

    ctx.restore()
  }
}
