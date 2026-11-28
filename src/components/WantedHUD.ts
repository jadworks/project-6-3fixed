import type { HeatHudState } from '../game/heatSystem'
import type { ApbHudIntel } from '../game/policeKnowledge'

const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2.4 14.95 8.5 21.7 9.45 16.8 14.2 18 20.9 12 17.7 6 20.9 7.2 14.2 2.3 9.45 9.05 8.5 12 2.4"/></svg>'
const STEALTH_EYE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.8"/><path d="m4 4 16 16"/></svg>'

export type WantedStateSnapshot = {
  crimeLevel: number
  heat?: HeatHudState
  apb?: ApbHudIntel
}

export type WantedStateListener = (snapshot: WantedStateSnapshot) => void

/**
 * Top-right GTA-style WantedHUD component:
 * - Positioned in the top-right corner with 5-star indicator (expanding to 6-star Military Lockdown).
 * - Progressive dynamic colors per wanted tier (1★ white -> 2★ gold -> 3★ orange -> 4★ red -> 5★/6★ red/blue strobe).
 * - Evasion blinks stars smoothly and shows a sleek crossed-eye SVG stealth badge when unrecognized.
 */
export class WantedHUD {
  readonly element: HTMLElement
  private readonly starsEl: HTMLElement
  private readonly segments: HTMLElement[]
  private readonly heatWrap: HTMLElement | null
  private readonly heatStatus: HTMLElement | null
  private readonly dispatchEtaEl: HTMLElement | null
  private readonly dispatchProgressWrap: HTMLElement | null
  private readonly dispatchProgressLabel: HTMLElement | null
  private readonly dispatchProgressTimer: HTMLElement | null
  private readonly dispatchProgressFill: HTMLElement | null
  private readonly heatFill: HTMLElement | null
  private readonly heatRing: SVGCircleElement | null
  private readonly apbWrap: HTMLElement | null
  private readonly stealthBadge: HTMLElement | null
  private readonly apbWeapon: HTMLElement | null
  private readonly apbVehicle: HTMLElement | null
  private readonly apbTicker: HTMLElement | null
  private readonly hotZoneEl: HTMLElement | null
  private readonly listeners = new Set<WantedStateListener>()
  private crimeLevel = 0
  private lastHeat?: HeatHudState
  private lastApb?: ApbHudIntel
  private tickerExpanded = false
  private unboundSource?: () => void

  constructor(container?: HTMLElement) {
    this.element = document.createElement('div')
    this.element.className = 'vbn-wanted-hud'
    this.element.innerHTML = WantedHUD.markup()
    if (container) container.append(this.element)

    this.starsEl = this.element.querySelector<HTMLElement>('[data-wanted]')!
    this.segments = Array.from(this.element.querySelectorAll<HTMLElement>('[data-wanted-segment]'))
    this.heatWrap = this.element.querySelector<HTMLElement>('[data-heat-wrap]')
    this.heatStatus = this.element.querySelector<HTMLElement>('[data-value="heat-status"]')
    this.dispatchEtaEl = this.element.querySelector<HTMLElement>('[data-dispatch-eta]')
    this.dispatchProgressWrap = this.element.querySelector<HTMLElement>('[data-dispatch-progress-wrap]')
    this.dispatchProgressLabel = this.element.querySelector<HTMLElement>('[data-dispatch-label]')
    this.dispatchProgressTimer = this.element.querySelector<HTMLElement>('[data-dispatch-timer]')
    this.dispatchProgressFill = this.element.querySelector<HTMLElement>('[data-dispatch-progress-fill]')
    this.heatFill = this.element.querySelector<HTMLElement>('[data-heat-fill]')
    this.heatRing = this.element.querySelector<SVGCircleElement>('[data-heat-ring]')
    this.apbWrap = this.element.querySelector<HTMLElement>('[data-apb-wrap]')
    this.stealthBadge = this.element.querySelector<HTMLElement>('[data-apb-stealth-badge]')
    this.apbWeapon = this.element.querySelector<HTMLElement>('[data-apb-weapon]')
    this.apbVehicle = this.element.querySelector<HTMLElement>('[data-apb-vehicle]')
    this.apbTicker = this.element.querySelector<HTMLElement>('[data-apb-ticker]')
    this.hotZoneEl = this.element.querySelector<HTMLElement>('[data-hot-zone]')
  }

  static markup(): string {
    const stars = Array.from(
      { length: 6 },
      (_, i) => `<span class="vbn-wanted-segment${i === 5 ? ' is-lockdown-star' : ''}" data-wanted-segment="${i + 1}"${i === 5 ? ' hidden' : ''} aria-hidden="true">${STAR_SVG}</span>`,
    ).join('')
    return `
      <div class="vbn-stars" data-wanted aria-label="Wanted level: 0 out of 5">${stars}</div>
      <div class="vbn-heat-wrap" data-heat-wrap hidden>
        <div class="vbn-heat-meta">
          <div class="vbn-heat-row">
            <span class="vbn-dispatch-eta" data-dispatch-eta hidden>ETA 0.0S</span>
            <span class="vbn-heat-status" data-value="heat-status">IN SIGHT</span>
          </div>
          <span class="vbn-heat-track"><i data-heat-fill></i></span>
        </div>
        <svg class="vbn-heat-ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="vbn-heat-ring-bg" cx="18" cy="18" r="14"/>
          <circle class="vbn-heat-ring-fg" data-heat-ring cx="18" cy="18" r="14"/>
        </svg>
      </div>
      <div class="vbn-dispatch-progress" data-dispatch-progress-wrap hidden>
        <div class="vbn-dispatch-progress-head">
          <span class="vbn-dispatch-progress-label" data-dispatch-label>Police Dispatch</span>
          <span class="vbn-dispatch-progress-timer" data-dispatch-timer>0.0S</span>
        </div>
        <span class="vbn-dispatch-progress-track"><i data-dispatch-progress-fill></i></span>
      </div>
      <div class="vbn-apb-wrap" data-apb-wrap hidden>
        <div class="vbn-apb-badges">
          <span class="vbn-apb-stealth-badge" data-apb-stealth-badge title="Unrecognized / stealth evasion" hidden>${STEALTH_EYE_SVG}<span>HIDDEN</span></span>
          <span class="vbn-apb-tag is-red" data-apb-weapon hidden>ARMED</span>
          <span class="vbn-apb-tag is-amber" data-apb-vehicle hidden>APB</span>
        </div>
        <div class="vbn-apb-ticker" data-apb-ticker hidden>APB: SCANNING…</div>
        <div class="vbn-hotzone-pill" data-hot-zone hidden>HOT CRIME ZONE</div>
      </div>
    `
  }

  /** Register a reactive listener invoked whenever the player's crime level changes. */
  subscribe(listener: WantedStateListener): () => void {
    this.listeners.add(listener)
    listener({ crimeLevel: this.crimeLevel, heat: this.lastHeat, apb: this.lastApb })
    return () => this.listeners.delete(listener)
  }

  /** Bind WantedHUD directly to an external reactive crime-level state store. */
  bindState(source: { subscribe: (fn: WantedStateListener) => () => void }): () => void {
    this.unboundSource?.()
    this.unboundSource = source.subscribe(snapshot => {
      this.setCrimeLevel(snapshot.crimeLevel, snapshot.heat, snapshot.apb)
    })
    return () => {
      this.unboundSource?.()
      this.unboundSource = undefined
    }
  }

  getCrimeLevel(): number {
    return this.crimeLevel
  }

  setTickerExpanded(expanded: boolean): void {
    this.tickerExpanded = expanded
    if (this.apbTicker) {
      this.apbTicker.hidden = !expanded || (!this.lastApb && this.crimeLevel <= 0)
    }
  }

  setCrimeLevel(wantedInput: number, heat?: HeatHudState, apb?: ApbHudIntel): void {
    const prevLevel = this.crimeLevel
    this.update(wantedInput, heat, apb)
    if (this.crimeLevel !== prevLevel) {
      const snap: WantedStateSnapshot = { crimeLevel: this.crimeLevel, heat, apb }
      for (const listener of this.listeners) listener(snap)
    }
  }

  update(wantedInput: number, heat?: HeatHudState, apb?: ApbHudIntel, hotZoneLabel?: string | null): void {
    const wanted = Math.max(0, Math.min(6, Math.floor(Number.isFinite(wantedInput) ? wantedInput : 0)))
    this.crimeLevel = wanted
    this.lastHeat = heat
    this.lastApb = apb
    const maxDisplay = wanted >= 6 ? 6 : 5

    for (let i = 0; i < this.segments.length; i += 1) {
      const seg = this.segments[i]
      const index = i + 1
      seg.hidden = index === 6 && wanted < 6
      seg.classList.toggle('is-lit', i < wanted)
      seg.dataset.level = String(wanted)
    }

    const inPursuit = Boolean(heat ? (heat.wanted > 0 && heat.inSight) : wanted > 0)
    const isEvading = Boolean(heat && heat.wanted > 0 && !heat.inSight)
    const isWitness = Boolean(heat && heat.phase === 'witness')

    this.starsEl.setAttribute('aria-label', `Wanted level: ${wanted} out of ${maxDisplay}`)
    this.starsEl.dataset.level = String(wanted)
    this.starsEl.classList.toggle('is-pursuit', inPursuit)
    this.starsEl.classList.toggle('is-evading', isEvading)
    this.starsEl.classList.toggle('is-witness', isWitness)
    this.starsEl.classList.toggle('is-lockdown', wanted >= 6)

    // Progressive fade on active cooldown stars as evasion approaches 100%
    if (isEvading && heat) {
      const fadeOpacity = Math.max(0.32, 1 - heat.cooldownProgress * 0.65)
      this.starsEl.style.setProperty('--evade-fade', fadeOpacity.toFixed(2))
    } else {
      this.starsEl.style.removeProperty('--evade-fade')
    }

    if (this.heatWrap) {
      const showHeat = Boolean(heat && heat.phase !== 'clear')
      this.heatWrap.hidden = !showHeat
      if (heat && showHeat) {
        this.heatWrap.dataset.phase = heat.phase
        const eta = heat.dispatchEta ?? 0
        const showEta = eta > 0.05 && !heat.inSight && heat.wanted > 0
        if (this.dispatchEtaEl) {
          this.dispatchEtaEl.hidden = !showEta
          if (showEta) {
            this.dispatchEtaEl.textContent = `ETA ${eta.toFixed(1)}S`
          }
        }
        if (this.heatStatus) {
          const displayStatus = showEta ? heat.statusText.replace(/\s*·\s*ETA\s+[\d.]+S/i, '') : heat.statusText
          if (this.heatStatus.textContent !== displayStatus) {
            this.heatStatus.textContent = displayStatus
          }
        }
        const pct = heat.phase === 'witness'
          ? heat.witnessProgress
          : heat.phase === 'evading'
            ? heat.cooldownProgress
            : heat.reinforcementProgress
        const clamped = Math.max(0, Math.min(1, pct))
        if (this.heatFill) this.heatFill.style.width = `${Math.round(clamped * 100)}%`
        if (this.heatRing) {
          const circumference = 87.96
          this.heatRing.style.strokeDasharray = `${circumference}`
          this.heatRing.style.strokeDashoffset = `${(circumference * (1 - clamped)).toFixed(2)}`
        }
      }
    }

    if (this.dispatchProgressWrap) {
      const eta = heat?.dispatchEta ?? 0
      const latency = Math.max(0.1, heat?.dispatchLatency ?? eta)
      const isDispatching = Boolean(heat && heat.wanted > 0 && eta > 0.01)
      const isWitnessAlert = Boolean(heat && heat.phase === 'witness')
      const showDispatchBar = isDispatching || isWitnessAlert
      this.dispatchProgressWrap.hidden = !showDispatchBar
      if (showDispatchBar && heat) {
        const remainingRatio = isWitnessAlert
          ? Math.max(0, Math.min(1, 1 - heat.witnessProgress))
          : Math.max(0, Math.min(1, eta / latency))
        if (this.dispatchProgressLabel) {
          this.dispatchProgressLabel.textContent = isWitnessAlert ? '911 Alert · Police Dispatch' : 'Police Dispatch'
        }
        if (this.dispatchProgressTimer) {
          this.dispatchProgressTimer.textContent = isWitnessAlert
            ? `${Math.round(heat.witnessProgress * 100)}%`
            : `${eta.toFixed(1)}S`
        }
        if (this.dispatchProgressFill) {
          this.dispatchProgressFill.style.width = `${Math.round(remainingRatio * 100)}%`
        }
      }
    }

    if (this.apbWrap) {
      const stealthActive = Boolean(
        wanted > 0 && isEvading && apb && (apb.outfitCleared || apb.cleanVehicle || apb.masked || !apb.faceIdentified),
      )
      const showWeapon = Boolean(wanted > 0 && apb?.armedClass)
      const showPlate = Boolean(wanted > 0 && apb?.vehicleApb)
      const showTicker = Boolean(this.tickerExpanded && apb && wanted > 0)
      const showApb = Boolean(hotZoneLabel || stealthActive || showWeapon || showPlate || showTicker)

      this.apbWrap.hidden = !showApb
      if (this.hotZoneEl) {
        this.hotZoneEl.hidden = !hotZoneLabel
        if (hotZoneLabel) this.hotZoneEl.textContent = `HOT ZONE: ${hotZoneLabel.toUpperCase()}`
      }
      if (this.stealthBadge) {
        this.stealthBadge.hidden = !stealthActive
      }
      if (this.apbWeapon) {
        this.apbWeapon.hidden = !showWeapon
        if (showWeapon && apb?.armedClass) this.apbWeapon.textContent = apb.armedClass.toUpperCase()
      }
      if (this.apbVehicle) {
        this.apbVehicle.hidden = !showPlate
        if (showPlate && apb) {
          this.apbVehicle.textContent = `APB ${apb.plateNumber ?? ''}`.trim()
        }
      }
      if (this.apbTicker) {
        this.apbTicker.hidden = !showTicker
        if (showTicker && apb) this.apbTicker.textContent = apb.tickerLine
      }
    }
  }

  dispose(): void {
    this.unboundSource?.()
    this.listeners.clear()
    this.element.remove()
  }
}
