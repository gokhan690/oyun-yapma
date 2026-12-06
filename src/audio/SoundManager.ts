const MAX_VOICES = 10
/** Çok notalı ödül/uyarı melodileri için saniyede üst sınır (normal oyunda üst üste yığılmasın). */
const MAX_MELODIES_PER_SEC = 3

export type AmbientMode = 'day' | 'night' | 'crisis' | 'idle'

export class SoundManager {
  private ctx: AudioContext | null = null
  private enabled = true
  private ambientEnabled = true
  /** Ana ses seviyesi 0..1 (tüm efektlerin kazancı bununla çarpılır). */
  private masterVolume = 0.7
  /** Aynı anda çalan osilatör sayısı — hızlı tıklamada sınırsız düğüm oluşmasın. */
  private activeVoices = 0
  private ambientMode: AmbientMode = 'idle'
  private ambientOsc: OscillatorNode | null = null
  private ambientGain: GainNode | null = null
  private ambientBaseVol = 0
  private lastComboPitch = 0

  /** Melodi zamanlayıcıları: yeni melodi eskisinin kalan notalarını iptal eder (üst üste binmez). */
  private melodyTimers: number[] = []
  /** Son 1 sn içinde başlayan melodiler: saniyede en çok MAX_MELODIES_PER_SEC. */
  private melodyStarts: number[] = []

  private melody(notes: number[], step: number, dur: number, vol: number, type: OscillatorType = 'sine'): void {
    if (!this.enabled) return
    const t = performance.now()
    this.melodyStarts = this.melodyStarts.filter((x) => t - x < 1000)
    if (this.melodyStarts.length >= MAX_MELODIES_PER_SEC) return
    this.melodyStarts.push(t)
    for (const id of this.melodyTimers) window.clearTimeout(id)
    this.melodyTimers = []
    notes.forEach((f, i) => {
      if (i === 0) { this.beep(f, dur, vol, type); return }
      this.melodyTimers.push(window.setTimeout(() => this.beep(f, dur, vol, type), i * step))
    })
  }

  private getContext(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext()
    return this.ctx
  }

  /** Kullanıcı hareketi sonrası çağrılır: bağlamı oluşturur ve uyandırır. */
  unlock(): void {
    try {
      this.getContext()
      this.resume()
    } catch { /* ses yok */ }
  }

  setVolume(v: number): void {
    this.masterVolume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.7))
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.value = this.ambientBaseVol * this.masterVolume
    }
  }

  getVolume(): number {
    return this.masterVolume
  }

  /** Düğme dokunuşu: çok kısa, çok kısık "tık"; her seferinde hafif farklı perde. */
  playTap(): void {
    if (!this.enabled) return
    const f = 760 * (0.94 + Math.random() * 0.12)
    this.beep(f, 0.04, 0.016, 'triangle')
  }

  /** Küçük kazanç: iki nota, kısa ve kısık (sık kullanım için). */
  playCoin(): void {
    if (!this.enabled) return
    const k = 0.97 + Math.random() * 0.06
    this.beep(988 * k, 0.07, 0.026, 'sine')
    window.setTimeout(() => this.beep(1319 * k, 0.1, 0.024, 'sine'), 55)
  }

  /** Reddedilen/devre dışı dokunuş: alçak, yumuşak "bonk". */
  playError(): void {
    if (!this.enabled) return
    this.thump(190, 0.1, 0.03)
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) this.stopAmbient()
  }

  isEnabled(): boolean {
    return this.enabled
  }

  setAmbientEnabled(enabled: boolean): void {
    this.ambientEnabled = enabled
    if (!enabled) this.stopAmbient()
  }

  isAmbientEnabled(): boolean {
    return this.ambientEnabled
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume()
  }

  /** Tok, tatmin edici tık — para sesi değil */
  playClick(critical = false, combo = 1): void {
    if (!this.enabled) return
    const base = 150 + Math.min(combo, 30) * 5
    this.thump(base, critical ? 0.12 : 0.085, critical ? 0.055 : 0.032)
    if (combo >= 10 && combo % 5 === 0) {
      this.beep(base * 1.45, 0.07, 0.026, 'sine')
    }
    if (combo >= 25) this.playComboMelody()
  }

  playComboMelody(): void {
    this.melody([523, 659, 784, 988], 60, 0.09, 0.045)
  }

  playPurchase(): void {
    this.melody([523, 659, 784], 60, 0.1, 0.036)
  }

  playPrestige(): void {
    this.melody([392, 494, 587, 784, 988, 1175], 85, 0.2, 0.075)
  }

  playDeath(): void {
    this.melody([220, 165, 130, 98], 130, 0.32, 0.07, 'triangle')
  }

  playLegendaryChest(): void {
    this.melody([440, 554, 659, 880, 1108, 1318], 68, 0.16, 0.065)
  }

  playReward(): void {
    this.melody([587, 740, 880], 70, 0.1, 0.034)
  }

  playCombo(combo: number): void {
    if (!this.enabled || combo < 10) return
    const freq = 400 + Math.min(combo, 30) * 15
    if (Math.abs(freq - this.lastComboPitch) > 20) {
      this.lastComboPitch = freq
      this.beep(freq, 0.11, 0.035, 'sine')
    }
  }

  playEvent(): void {
    this.melody([740, 988], 80, 0.12, 0.04)
  }

  playAchievement(): void {
    this.melody([523, 659, 784, 1047], 70, 0.13, 0.042)
  }

  playDisaster(): void {
    if (!this.enabled) return
    this.thump(80, 0.24, 0.065)
    window.setTimeout(() => this.thump(60, 0.28, 0.055), 150)
  }

  playRaid(): void {
    if (!this.enabled) return
    for (let i = 0; i < 4; i++) {
      window.setTimeout(() => this.beep(880, 0.12, 0.06, 'sawtooth'), i * 150)
      window.setTimeout(() => this.beep(660, 0.10, 0.05, 'sawtooth'), i * 150 + 75)
    }
  }

  playRivalAttack(): void {
    this.melody([220, 196, 175], 120, 0.28, 0.055, 'sawtooth')
  }

  playCityUnlock(): void {
    this.melody([523, 659, 784, 1047, 1319], 70, 0.18, 0.06)
  }

  playVictory(): void {
    this.melody([523, 659, 784, 1047, 784, 1047, 1319], 120, 0.28, 0.075, 'triangle')
  }

  setAmbient(mode: AmbientMode): void {
    if (!this.enabled || !this.ambientEnabled) return
    if (mode === this.ambientMode && this.ambientOsc) return
    this.ambientMode = mode
    this.stopAmbient()
    if (mode === 'idle') return
    try {
      const ctx = this.getContext()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      const configs: Record<AmbientMode, { freq: number; vol: number }> = {
        day: { freq: 220, vol: 0.015 },
        night: { freq: 165, vol: 0.01 },
        crisis: { freq: 130, vol: 0.018 },
        idle: { freq: 0, vol: 0 },
      }
      const cfg = configs[mode]
      osc.frequency.value = cfg.freq
      this.ambientBaseVol = cfg.vol
      gain.gain.value = cfg.vol * this.masterVolume
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      this.ambientOsc = osc
      this.ambientGain = gain
    } catch {
      // audio unavailable
    }
  }

  stopAmbient(): void {
    try {
      this.ambientOsc?.stop()
      this.ambientOsc?.disconnect()
      this.ambientGain?.disconnect()
    } catch { /* noop */ }
    this.ambientOsc = null
    this.ambientGain = null
  }

  /** Düğümleri bitince (veya bağlam uykudaysa zaman aşımıyla) serbest bırak. */
  private releaseVoice(osc: OscillatorNode, gain: GainNode, duration: number): void {
    let done = false
    const free = (): void => {
      if (done) return
      done = true
      this.activeVoices = Math.max(0, this.activeVoices - 1)
      try { osc.disconnect(); gain.disconnect() } catch { /* noop */ }
    }
    osc.onended = free
    window.setTimeout(free, (duration + 0.4) * 1000)
  }

  private thump(frequency: number, duration: number, volume: number): void {
    if (!this.enabled || this.masterVolume < 0.01 || this.activeVoices >= MAX_VOICES) return
    volume *= this.masterVolume
    try {
      this.activeVoices++
      const ctx = this.getContext()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(frequency, ctx.currentTime)
      osc.frequency.exponentialRampToValueAtTime(frequency * 0.4, ctx.currentTime + duration)
      gain.gain.setValueAtTime(0.001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(Math.max(volume, 0.002), ctx.currentTime + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + duration)
      this.releaseVoice(osc, gain, duration)
    } catch { this.activeVoices = Math.max(0, this.activeVoices - 1) }
  }

  private beep(
    frequency: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
  ): void {
    if (!this.enabled || this.masterVolume < 0.01 || this.activeVoices >= MAX_VOICES) return
    volume *= this.masterVolume
    try {
      this.activeVoices++
      const ctx = this.getContext()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(frequency, ctx.currentTime)
      gain.gain.setValueAtTime(0.001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(Math.max(volume, 0.002), ctx.currentTime + 0.014)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + duration)
      this.releaseVoice(osc, gain, duration)
    } catch { this.activeVoices = Math.max(0, this.activeVoices - 1) }
  }
}
