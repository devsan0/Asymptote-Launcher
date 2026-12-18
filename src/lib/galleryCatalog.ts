import type { CustomGalleryImage } from '../types/launcher'

export const DEFAULT_HERO_IMAGE = 'gallery-01'
export const DEFAULT_HERO_SHADE = 25
export const DEFAULT_HERO_TRANSPARENCY = 0
export const MIN_HERO_SHADE = 0
export const MAX_HERO_SHADE = 100
export const MIN_HERO_TRANSPARENCY = 0
export const MAX_HERO_TRANSPARENCY = 100
export const MAX_CUSTOM_GALLERY = 8
export const MAX_CUSTOM_IMAGE_CHARS = 1_000_000

export const BUILTIN_HERO_IMAGE_IDS = [
  'gallery-01',
  'gallery-02',
  'gallery-03',
  'gallery-04',
  'gallery-05',
  'gallery-06',
  'gallery-07',
  'gallery-08',
  'gallery-09',
  'gallery-10',
] as const

const customImageDataUrl = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/
const customImageId = /^custom-[A-Za-z0-9_-]{6,64}$/

export function isBuiltinHeroImage(value: unknown): value is string {
  return typeof value === 'string' && (BUILTIN_HERO_IMAGE_IDS as readonly string[]).includes(value)
}

export function normalizeCustomGallery(value: unknown): CustomGalleryImage[] {
  if (!Array.isArray(value)) return []
  const result: CustomGalleryImage[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Partial<CustomGalleryImage>
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const dataUrl = typeof item.dataUrl === 'string' ? item.dataUrl : ''
    if (!customImageId.test(id) || seen.has(id) || dataUrl.length > MAX_CUSTOM_IMAGE_CHARS || !customImageDataUrl.test(dataUrl)) continue
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 48) : 'Своя картинка'
    result.push({ id, name, dataUrl })
    seen.add(id)
    if (result.length >= MAX_CUSTOM_GALLERY) break
  }
  return result
}

export function normalizeHeroImage(value: unknown, customGallery: CustomGalleryImage[]): string {
  if (isBuiltinHeroImage(value)) return value
  if (typeof value === 'string' && customGallery.some((image) => image.id === value)) return value
  return DEFAULT_HERO_IMAGE
}

function normalizePercent(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, Math.round(numeric)))
}

export function normalizeHeroShade(value: unknown): number {
  return normalizePercent(value, DEFAULT_HERO_SHADE, MIN_HERO_SHADE, MAX_HERO_SHADE)
}

export function normalizeHeroTransparency(value: unknown): number {
  return normalizePercent(value, DEFAULT_HERO_TRANSPARENCY, MIN_HERO_TRANSPARENCY, MAX_HERO_TRANSPARENCY)
}

export function createCustomImageId(): string {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `custom-${suffix}`
}
