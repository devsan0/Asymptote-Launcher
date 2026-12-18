import { describe, expect, it } from 'vitest'
import { createCustomImageId, DEFAULT_HERO_IMAGE, DEFAULT_HERO_SHADE, DEFAULT_HERO_TRANSPARENCY, MAX_CUSTOM_GALLERY, MAX_CUSTOM_IMAGE_CHARS, normalizeCustomGallery, normalizeHeroImage, normalizeHeroShade, normalizeHeroTransparency } from '../src/lib/galleryCatalog'

const image = (id: string, dataUrl = 'data:image/jpeg;base64,AAAA') => ({ id, name: `Фон ${id}`, dataUrl })

describe('gallery settings', () => {
  it('keeps valid custom images and drops malformed entries', () => {
    const result = normalizeCustomGallery([
      image('custom-one-0001'),
      { id: 'custom-bad-0001', name: 'bad', dataUrl: 'javascript:alert(1)' },
      { id: 'custom-svg-0001', name: 'svg', dataUrl: 'data:image/svg+xml;base64,AAAA' },
      { id: 'custom-empty-0001', name: 'empty', dataUrl: 'data:image/jpeg;base64,' },
      { id: 'custom-huge-0001', name: 'huge', dataUrl: `data:image/jpeg;base64,${'A'.repeat(MAX_CUSTOM_IMAGE_CHARS)}` },
      { id: 'custom-one', name: 'short id', dataUrl: 'data:image/jpeg;base64,AAAA' },
      image('custom-one-0001', 'data:image/jpeg;base64,BBBB'),
      null,
      'custom-two-0001',
    ])
    expect(result).toEqual([image('custom-one-0001')])
  })

  it('caps the custom gallery and sanitizes names', () => {
    const entries = Array.from({ length: MAX_CUSTOM_GALLERY + 3 }, (_, index) => ({
      id: `custom-image-${index}`,
      name: `  ${'x'.repeat(80)}  `,
      dataUrl: 'data:image/png;base64,AAAA',
    }))
    const result = normalizeCustomGallery(entries)
    expect(result).toHaveLength(MAX_CUSTOM_GALLERY)
    expect(result[0].name).toHaveLength(48)
    expect(normalizeCustomGallery([{ id: 'custom-no-name-0001', name: '   ', dataUrl: 'data:image/webp;base64,AAAA' }])[0].name).toBe('Своя картинка')
  })

  it('resolves hero image to a builtin, an existing custom image or the default', () => {
    const custom = [image('custom-existing-0001')]
    expect(normalizeHeroImage('gallery-04', custom)).toBe('gallery-04')
    expect(normalizeHeroImage('custom-existing-0001', custom)).toBe('custom-existing-0001')
    expect(normalizeHeroImage('custom-missing-0001', custom)).toBe(DEFAULT_HERO_IMAGE)
    expect(normalizeHeroImage(undefined, custom)).toBe(DEFAULT_HERO_IMAGE)
    expect(normalizeHeroImage('default', custom)).toBe(DEFAULT_HERO_IMAGE)
    expect(DEFAULT_HERO_IMAGE).toBe('gallery-01')
  })

  it('clamps the hero shade to a whole percentage', () => {
    expect(normalizeHeroShade(0)).toBe(0)
    expect(normalizeHeroShade(42.6)).toBe(43)
    expect(normalizeHeroShade(100)).toBe(100)
    expect(normalizeHeroShade(180)).toBe(100)
    expect(normalizeHeroShade(-25)).toBe(0)
    expect(normalizeHeroShade('35')).toBe(35)
    expect(normalizeHeroShade('')).toBe(DEFAULT_HERO_SHADE)
    expect(normalizeHeroShade(undefined)).toBe(DEFAULT_HERO_SHADE)
    expect(normalizeHeroShade(Number.NaN)).toBe(DEFAULT_HERO_SHADE)
  })

  it('clamps hero transparency to a whole percentage', () => {
    expect(normalizeHeroTransparency(0)).toBe(0)
    expect(normalizeHeroTransparency(54.4)).toBe(54)
    expect(normalizeHeroTransparency(100)).toBe(100)
    expect(normalizeHeroTransparency(140)).toBe(100)
    expect(normalizeHeroTransparency(-10)).toBe(0)
    expect(normalizeHeroTransparency('20')).toBe(20)
    expect(normalizeHeroTransparency(undefined)).toBe(DEFAULT_HERO_TRANSPARENCY)
    expect(normalizeHeroTransparency('abc')).toBe(DEFAULT_HERO_TRANSPARENCY)
  })

  it('creates unique custom image ids', () => {
    const first = createCustomImageId()
    const second = createCustomImageId()
    expect(first).toMatch(/^custom-[A-Za-z0-9_-]{6,64}$/)
    expect(first).not.toBe(second)
  })
})
