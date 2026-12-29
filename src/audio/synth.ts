export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** 切曲时保留短淡出。退到后台时，连同正在淡出的通道一起切断。 */
export class Channel {
  private readonly output: GainNode
  private readonly voices = new Set<OscillatorNode>()
  private fading = false

  constructor(
    readonly context: AudioContext,
    private readonly channels: Set<Channel>,
  ) {
    this.output = context.createGain()
    this.output.gain.value = 0
    this.output.connect(context.destination)
    channels.add(this)
  }

  volume(level: number) {
    this.output.gain.setTargetAtTime(level, this.context.currentTime, 0.009)
  }

  connect(osc: OscillatorNode, envelope: GainNode) {
    osc.connect(envelope).connect(this.output)
    this.voices.add(osc)
    osc.onended = () => {
      osc.onended = null
      osc.disconnect()
      envelope.disconnect()
      this.voices.delete(osc)
      if (this.fading && !this.voices.size) this.disconnect()
    }
  }

  fade() {
    if (!this.voices.size) return this.disconnect()
    this.fading = true
    this.volume(0)
    const end = this.context.currentTime + 0.054
    for (const osc of this.voices) osc.stop(end)
  }

  disconnect() {
    this.fading = false
    this.output.disconnect()
    this.channels.delete(this)
    for (const osc of this.voices) osc.stop()
    this.voices.clear()
  }
}

/** 逐音独立包络。木质敲击起音快，长音留出吹奏的气头和收尾。 */
export function tone(
  bus: Channel,
  at: number,
  frequency: number,
  length: number,
  volume: number,
  wave: 'sine' | 'triangle' = 'sine',
  glide = frequency,
  breath = false,
) {
  const context = bus.context
  const osc = context.createOscillator()
  const envelope = context.createGain()
  osc.type = wave
  osc.frequency.setValueAtTime(frequency, at)
  if (glide !== frequency) {
    osc.frequency.exponentialRampToValueAtTime(glide, at + length * (breath ? 0.18 : 0.82))
  }
  const gain = envelope.gain
  gain.setValueAtTime(0, at)
  gain.linearRampToValueAtTime(volume, at + (breath ? 0.04 : 0.004))
  gain.exponentialRampToValueAtTime(volume * (breath ? 0.7 : 0.23), at + length * (breath ? 0.66 : 0.32))
  gain.exponentialRampToValueAtTime(0.0001, at + length - 0.003)
  gain.linearRampToValueAtTime(0, at + length)
  bus.connect(osc, envelope)
  osc.start(at)
  osc.stop(at + length)
}
