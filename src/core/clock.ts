import { HZ } from './types'

/** 仅把前台流逝时间转换成逻辑步。切走页面、重开或恢复时由宿主重置。 */
export class FixedClock {
  private remainder = 0

  /** 两次逻辑更新间的绘制比例，不参与命中或经济计算。 */
  get fraction() {
    return Math.max(0, this.remainder / 1000)
  }

  advance(milliseconds: number, speed: 1 | 2, step: () => void) {
    this.remainder += Math.min(250, Math.max(0, milliseconds)) * speed * HZ
    const count = Math.floor((this.remainder + 1e-7) / 1000)
    this.remainder -= count * 1000
    for (let i = 0; i < count; i++) step()
    return count
  }

  reset() {
    this.remainder = 0
  }
}
