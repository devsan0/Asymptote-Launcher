import os from 'node:os'

export function memoryLimits(totalBytes = os.totalmem()) {
  // Windows reports 15.9 GB for a 16 GB machine; show the real installed size.
  const totalMemoryGb = Math.max(1, Math.round(totalBytes / 1024 ** 3))
  const maxMemoryGb = Math.max(2, totalMemoryGb)
  return { totalMemoryGb, maxMemoryGb, recommendedMemoryGb: Math.min(8, maxMemoryGb) }
}

export function clampMemory(value: unknown, totalBytes = os.totalmem()) {
  const { maxMemoryGb, recommendedMemoryGb } = memoryLimits(totalBytes)
  const requested = Number(value) || recommendedMemoryGb
  return Math.min(maxMemoryGb, Math.max(2, Math.round(requested)))
}
