export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** 逐音独立包络。木质敲击起音快，长音留出吹奏的气头和收尾。 */
export function tone(
  bus: GainNode,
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
  osc.connect(envelope).connect(bus)
  osc.start(at)
  osc.stop(at + length)
}
