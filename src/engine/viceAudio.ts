export type AudioTelemetryOpts = {
  approachSpeed?: number
  pursuerDist?: number
  engineStalled?: boolean
  cranking?: boolean
  turbo?: boolean
  rpmRatio?: number
  playerSiren?: boolean
}

export class ViceAudio {
  private context?: AudioContext
  private master?: GainNode
  private engine?: OscillatorNode
  private engineSub?: OscillatorNode
  private engineFilter?: BiquadFilterNode
  private engineGain?: GainNode
  private siren?: OscillatorNode
  private sirenGain?: GainNode
  private nextBeat = 0
  private beat = 0
  private cutsceneActive = false
  private prevThrottleSpeed = 0
  muted = false

  unlock(): void {
    if (!this.context) {
      const c = new AudioContext(); this.context = c
      const master = c.createGain(); master.gain.value = this.muted ? 0 : .17; master.connect(c.destination); this.master = master
      const engine = c.createOscillator(), engineSub = c.createOscillator(), engineFilter = c.createBiquadFilter(), engineGain = c.createGain()
      engine.type = 'sawtooth'; engine.frequency.value = 58
      engineSub.type = 'triangle'; engineSub.frequency.value = 34
      engineFilter.type = 'lowpass'; engineFilter.frequency.value = 320; engineFilter.Q.value = 2.4
      engineGain.gain.value = 0
      engine.connect(engineFilter)
      engineSub.connect(engineFilter)
      engineFilter.connect(engineGain).connect(master)
      engine.start(); engineSub.start()
      this.engine = engine; this.engineSub = engineSub; this.engineFilter = engineFilter; this.engineGain = engineGain

      const siren = c.createOscillator(), sirenGain = c.createGain()
      siren.type = 'triangle'; siren.frequency.value = 660; sirenGain.gain.value = 0
      siren.connect(sirenGain).connect(master); siren.start(); this.siren = siren; this.sirenGain = sirenGain
      this.nextBeat = c.currentTime + .1
    }
    void this.context.resume()
  }

  toggle(): boolean {
    this.muted = !this.muted
    if (this.muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel() } catch {}
    }
    if (this.master && this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : .17, this.context.currentTime, .03)
    return this.muted
  }

  setCutsceneMode(active: boolean): void {
    this.cutsceneActive = active
  }

  update(
    speed: number,
    inVehicle: boolean,
    wanted: number,
    playing: boolean,
    inSight = true,
    opts: AudioTelemetryOpts = {},
  ): void {
    const c = this.context
    if (!c || !this.engine || !this.engineSub || !this.engineFilter || !this.engineGain || !this.siren || !this.sirenGain) return
    const t = c.currentTime
    const absSpd = Math.abs(speed)
    const stalled = Boolean(opts.engineStalled)
    const cranking = Boolean(opts.cranking)

    // Dual-harmonic V8 idle rumble + speed/RPM harmonic climb
    const baseHz = cranking ? 26 + (Math.sin(t * 24) * 6) : stalled ? 0 : 42 + Math.min(138, absSpd * 3.1)
    this.engine.frequency.setTargetAtTime(Math.max(24, baseHz), t, .06)
    this.engineSub.frequency.setTargetAtTime(Math.max(18, baseHz * 0.56), t, .06)
    this.engineFilter.frequency.setTargetAtTime(stalled ? 120 : 210 + Math.min(1100, absSpd * 28), t, .08)
    const engVol = !playing || !inVehicle ? 0 : stalled && !cranking ? 0 : cranking ? .12 : .16
    this.engineGain.gain.setTargetAtTime(engVol, t, .09)

    // Turbo blowoff chirp when lifting off high-speed boost/throttle
    if (playing && inVehicle && opts.turbo && this.prevThrottleSpeed > 22 && absSpd < this.prevThrottleSpeed - 1.2 && Math.random() < 0.14) {
      this.turboBlowoff()
    }
    this.prevThrottleSpeed = absSpd

    // Doppler-shifted dual-tone police siren
    const approach = Math.max(-25, Math.min(25, opts.approachSpeed ?? 0))
    const doppler = 1 + approach * 0.0085
    const dist = opts.pursuerDist ?? 40
    const distAtten = Number.isFinite(dist) ? Math.max(0.22, Math.min(1.0, 1.15 - dist / 120)) : 0.25
    const sirenActive = wanted > 0 || (inVehicle && Boolean(opts.playerSiren))
    const wail = (Math.floor(t * (inSight ? 2.4 : 1.4)) % 2 === 0 ? 640 : 815) * doppler
    const yelp = (620 + 210 * (.5 + .5 * Math.sin(t * (inSight ? 5.6 + wanted * 0.35 : 2.8)))) * doppler
    this.siren.frequency.setTargetAtTime((wanted >= 3 || opts.playerSiren) && inSight ? yelp : wail, t, .035)
    const sirenVol = playing && sirenActive
      ? (wanted > 0 ? (inSight ? Math.min(0.085, (.042 + wanted * 0.005) * distAtten) : .022 * distAtten) : 0.052)
      : 0
    this.sirenGain.gain.setTargetAtTime(sirenVol, t, .1)

    if ((playing || this.cutsceneActive) && t >= this.nextBeat) {
      this.nextBeat = t + (this.cutsceneActive ? .36 : .29)
      const notes = this.cutsceneActive
        ? [146.83, 0, 220, 174.61, 0, 261.63, 196, 0]
        : [110, 0, 164.81, 0, 130.81, 0, 196, 0]
      const vol = this.cutsceneActive ? .032 : .045
      if (notes[this.beat % notes.length]) this.note(notes[this.beat % notes.length], this.cutsceneActive ? .28 : .13, vol)
      if (this.beat % 2 === 0) this.note(this.cutsceneActive ? 73.42 : 55, this.cutsceneActive ? .2 : .09, this.cutsceneActive ? .07 : .11)
      this.beat++
    }
  }

  private note(frequency: number, duration: number, volume: number): void {
    if (!this.context || !this.master) return
    const c = this.context, osc = c.createOscillator(), gain = c.createGain(), t = c.currentTime
    osc.type = 'triangle'; osc.frequency.setValueAtTime(frequency, t)
    gain.gain.setValueAtTime(volume, t); gain.gain.exponentialRampToValueAtTime(.001, t + duration)
    osc.connect(gain).connect(this.master); osc.start(t); osc.stop(t + duration)
  }

  turboBlowoff(): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime, dur = 0.16
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0)
    for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const src = c.createBufferSource(), hp = c.createBiquadFilter(), g = c.createGain()
    src.buffer = buf; hp.type = 'bandpass'; hp.frequency.setValueAtTime(3400, t); hp.frequency.exponentialRampToValueAtTime(1400, t + dur); hp.Q.value = 3.2
    g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(hp).connect(g).connect(this.master); src.start(t)
  }

  carHorn(police = false): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime
    if (police) {
      const osc = c.createOscillator(), g = c.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(420, t)
      osc.frequency.exponentialRampToValueAtTime(620, t + 0.14)
      g.gain.setValueAtTime(0.12, t)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
      osc.connect(g).connect(this.master)
      osc.start(t); osc.stop(t + 0.19)
      return
    }
    for (const freq of [349.23, 440]) {
      const osc = c.createOscillator(), filter = c.createBiquadFilter(), g = c.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(freq, t)
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(1400, t)
      g.gain.setValueAtTime(0.09, t)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22)
      osc.connect(filter).connect(g).connect(this.master)
      osc.start(t); osc.stop(t + 0.23)
    }
  }

  nitroBoost(): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime, dur = 0.22
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0)
    for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain()
    src.buffer = buf; bp.type = 'bandpass'; bp.frequency.setValueAtTime(520, t); bp.frequency.exponentialRampToValueAtTime(2200, t + dur); bp.Q.value = 1.6
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(bp).connect(g).connect(this.master); src.start(t)
  }

  suspensionCreak(intensity = 0.6): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime
    const osc = c.createOscillator(), g = c.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(115, t)
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.12)
    g.gain.setValueAtTime(Math.min(0.18, 0.06 + intensity * 0.1), t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13)
    osc.connect(g).connect(this.master); osc.start(t); osc.stop(t + 0.14)
  }

  crashSynth(strength = 10, glassShatter = false): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime
    const dur = Math.min(0.38, 0.16 + strength * 0.01)
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0)
    for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 1.5)
    const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain()
    src.buffer = buf; bp.type = 'bandpass'; bp.frequency.setValueAtTime(640, t); bp.Q.value = 1.6
    g.gain.setValueAtTime(Math.min(0.7, 0.25 + strength * 0.03), t)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(bp).connect(g).connect(this.master); src.start(t)
    this.note(58, 0.2, Math.min(0.28, 0.1 + strength * 0.012))
    if (glassShatter) {
      for (let i = 0; i < 4; i++) {
        window.setTimeout(() => this.note(2200 + i * 540 + Math.random() * 420, 0.055, 0.075), i * 24)
      }
    }
  }

  starterCrank(success = false): void {
    if (this.muted || !this.context || !this.master) return
    this.note(72, 0.09, 0.12)
    window.setTimeout(() => this.note(68, 0.09, 0.11), 95)
    if (success) window.setTimeout(() => this.note(132, 0.16, 0.14), 195)
  }

  phoneTone(kind: 'beep' | 'ring' | 'shutter' | 'respray' | 'hotdog'): void {
    if (this.muted) return
    if (kind === 'beep') {
      this.note(920, 0.045, 0.06)
    } else if (kind === 'ring') {
      this.note(1046.5, 0.09, 0.08)
      window.setTimeout(() => this.note(1318.5, 0.09, 0.08), 110)
      window.setTimeout(() => this.note(1568, 0.12, 0.08), 220)
    } else if (kind === 'shutter') {
      this.note(1720, 0.03, 0.09)
      window.setTimeout(() => this.note(640, 0.04, 0.06), 45)
    } else if (kind === 'respray') {
      if (this.context && this.master) {
        const c = this.context, t = c.currentTime, dur = 0.36
        const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0)
        for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * 0.4
        const src = c.createBufferSource(), hp = c.createBiquadFilter(), g = c.createGain()
        src.buffer = buf; hp.type = 'highpass'; hp.frequency.setValueAtTime(2200, t)
        g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur)
        src.connect(hp).connect(g).connect(this.master); src.start(t)
      }
      window.setTimeout(() => this.note(587.3, 0.14, 0.09), 260)
    } else {
      this.note(523.25, 0.08, 0.08)
      window.setTimeout(() => this.note(659.25, 0.11, 0.08), 80)
    }
  }

  /** Subtle procedural vocal cadence syllable for animated character dialogue. */
  voiceCadence(pitchHz: number): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, osc = c.createOscillator(), filter = c.createBiquadFilter(), gain = c.createGain(), t = c.currentTime
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(pitchHz * (0.94 + Math.random() * 0.14), t)
    filter.type = 'bandpass'; filter.frequency.setValueAtTime(950, t); filter.Q.setValueAtTime(2.5, t)
    gain.gain.setValueAtTime(.022, t); gain.gain.exponentialRampToValueAtTime(.001, t + .075)
    osc.connect(filter).connect(gain).connect(this.master); osc.start(t); osc.stop(t + .08)
  }

  dispatchAlert(): void {
    this.dispatchRadio(1)
  }

  /** Police radio dispatch squelch + priority chirp scaled by wanted level (1..6). */
  dispatchRadio(level: number): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime
    const n = Math.floor(c.sampleRate * 0.08)
    const buf = c.createBuffer(1, n, c.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * 0.35
    const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain()
    src.buffer = buf; bp.type = 'bandpass'; bp.frequency.setValueAtTime(2100, t); bp.Q.setValueAtTime(3.2, t)
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08)
    src.connect(bp).connect(g).connect(this.master); src.start(t)
    const base = level >= 6 ? 1240 : level >= 3 ? 1080 : 940
    this.note(base, .07, .075)
    window.setTimeout(() => this.note(base * 1.32, .11, .08), 85)
    if (level >= 4) window.setTimeout(() => this.note(base * 1.5, .14, .085), 185)
  }

  shoot(): void {
    this.shootWeapon('handgun', false)
  }

  shootWeapon(category: string, suppressed: boolean): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime
    if (suppressed) {
      const n = Math.floor(c.sampleRate * 0.06)
      const data = c.createBuffer(1, n, c.sampleRate)
      const ch = data.getChannelData(0)
      for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2)
      const src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain()
      src.buffer = data; filter.type = 'bandpass'; filter.frequency.setValueAtTime(1400, t); filter.Q.setValueAtTime(2.2, t)
      gain.gain.setValueAtTime(0.32, t); gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06)
      src.connect(filter).connect(gain).connect(this.master); src.start(t)
      this.note(165, 0.05, 0.09)
      return
    }
    const dur = category === 'shotgun' || category === 'precision' || category === 'heavy' ? 0.22 : category === 'smg' ? 0.09 : 0.14
    const n = Math.floor(c.sampleRate * dur), data = c.createBuffer(1, n, c.sampleRate)
    const channel = data.getChannelData(0)
    for (let i = 0; i < n; i++) channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, category === 'shotgun' ? 1.3 : 1.9)
    const src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain()
    src.buffer = data; filter.type = 'lowpass'
    filter.frequency.setValueAtTime(category === 'smg' ? 2400 : category === 'precision' ? 2600 : 1850, t)
    filter.frequency.exponentialRampToValueAtTime(category === 'shotgun' ? 260 : 460, t + dur)
    gain.gain.setValueAtTime(category === 'shotgun' ? 0.92 : category === 'precision' ? 0.85 : 0.68, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(filter).connect(gain).connect(this.master); src.start(t)

    const boom = c.createOscillator(), boomGain = c.createGain()
    const lowHz = category === 'shotgun' || category === 'heavy' ? 88 : category === 'rifle' ? 132 : category === 'smg' ? 155 : 115
    boom.type = 'sine'; boom.frequency.setValueAtTime(lowHz, t); boom.frequency.exponentialRampToValueAtTime(42, t + dur)
    boomGain.gain.setValueAtTime(category === 'shotgun' ? 0.3 : 0.2, t); boomGain.gain.exponentialRampToValueAtTime(0.001, t + dur)
    boom.connect(boomGain).connect(this.master); boom.start(t); boom.stop(t + dur + 0.01)
  }

  meleeSwing(): void {
    if (this.muted) return
    this.note(190, 0.08, 0.09)
  }

  hitmarker(kind: 'normal' | 'critical' | 'armor' = 'normal'): void {
    if (this.muted) return
    if (kind === 'critical') {
      this.note(1480, 0.055, 0.08)
      window.setTimeout(() => this.note(1880, 0.06, 0.075), 40)
    } else if (kind === 'armor') {
      this.note(920, 0.05, 0.075)
    } else {
      this.note(1180, 0.04, 0.06)
    }
  }

  reload(): void {
    if (this.muted) return
    this.note(420, 0.05, 0.06)
    window.setTimeout(() => this.note(680, 0.06, 0.06), 110)
  }

  dryFire(): void {
    if (this.muted) return
    this.note(980, 0.03, 0.05)
  }

  explosion(): void {
    if (this.muted || !this.context || !this.master) return
    const c = this.context, t = c.currentTime, dur = 0.45
    const n = Math.floor(c.sampleRate * dur), data = c.createBuffer(1, n, c.sampleRate)
    const ch = data.getChannelData(0)
    for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 1.15)
    const src = c.createBufferSource(), lp = c.createBiquadFilter(), g = c.createGain()
    src.buffer = data; lp.type = 'lowpass'; lp.frequency.setValueAtTime(750, t); lp.frequency.exponentialRampToValueAtTime(90, t + dur)
    g.gain.setValueAtTime(0.95, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(lp).connect(g).connect(this.master); src.start(t)
    this.note(62, 0.42, 0.34)
  }

  gymRep(): void {
    if (this.muted) return
    this.note(220, 0.08, 0.08)
    window.setTimeout(() => this.note(330, 0.12, 0.08), 85)
  }

  recruitWhistle(): void {
    if (this.muted) return
    this.note(980, 0.09, 0.065)
    window.setTimeout(() => this.note(1240, 0.11, 0.065), 80)
  }

  turfCaptured(): void {
    if (this.muted) return
    this.note(392, 0.14, 0.09)
    window.setTimeout(() => this.note(493.88, 0.14, 0.09), 110)
    window.setTimeout(() => this.note(587.33, 0.25, 0.11), 220)
  }

  robbery(): void {
    this.note(330, .12, .08); window.setTimeout(() => this.note(494, .16, .08), 70)
  }

  impact(): void { this.note(70, .16, .22) }
}
