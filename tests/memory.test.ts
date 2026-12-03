import { describe, expect, it } from 'vitest'
import { clampMemory, memoryLimits } from '../electron/main/memory'

const GiB = 1024 ** 3

describe('physical memory limits', () => {
  it('allows using all installed memory on a 16 GiB computer', () => {
    expect(memoryLimits(16 * GiB)).toEqual({ totalMemoryGb: 16, maxMemoryGb: 16, recommendedMemoryGb: 8 })
  })
  it('never recommends more than 8 GiB', () => {
    expect(memoryLimits(4 * GiB)).toEqual({ totalMemoryGb: 4, maxMemoryGb: 4, recommendedMemoryGb: 4 })
  })
  it('never allows the slider value above the physical limit', () => {
    expect(clampMemory(128, 16 * GiB)).toBe(16)
    expect(clampMemory(1, 16 * GiB)).toBe(2)
    expect(clampMemory(10, 8 * GiB)).toBe(8)
  })
})
