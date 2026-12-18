import { describe, expect, it } from 'vitest'
import {
  buildThemeVars,
  BUILTIN_THEMES,
  createCustomTheme,
  createCustomThemeId,
  DEFAULT_CUSTOM_THEME_NAME,
  DEFAULT_THEME,
  MAX_CUSTOM_THEMES,
  MAX_THEME_NAME,
  nextCustomThemeName,
  normalizeCustomThemes,
  normalizeHex,
  normalizeTheme,
  themeLabel,
  themePalette,
} from '../src/lib/themeCatalog'
import type { CustomTheme } from '../src/types/launcher'

const theme = (id: string, overrides: Partial<CustomTheme> = {}): CustomTheme => ({
  id: id as CustomTheme['id'],
  name: `Тема ${id}`,
  background: '#112233',
  accent: '#445566',
  accentDeep: '#778899',
  text: '#AABBCC',
  ...overrides,
})

describe('custom themes', () => {
  it('normalizes hex colors and falls back to the brass palette', () => {
    expect(normalizeHex('#abcdef', '#000000')).toBe('#ABCDEF')
    expect(normalizeHex('#abc', '#0A3323')).toBe('#0A3323')
    expect(normalizeHex('red', '#0A3323')).toBe('#0A3323')
    expect(normalizeHex(42, '#0A3323')).toBe('#0A3323')
  })

  it('keeps valid custom themes, fixes colors and drops malformed entries', () => {
    const result = normalizeCustomThemes([
      theme('custom-one-0001', { name: '  Закат  ', background: '#aabbcc', accent: '#123' }),
      { id: 'custom-bad', name: 'short id' },
      { id: 'custom-one-0001', name: 'duplicate' },
      { id: 'theme-0001', name: 'no prefix' },
      null,
      'custom-two-0001',
      theme('custom-noname-0001', { name: '   ', text: '#abcdef' }),
    ])
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({
      id: 'custom-one-0001',
      name: 'Закат',
      background: '#AABBCC',
      accent: '#EFBB55',
      accentDeep: '#778899',
      text: '#AABBCC',
    })
    expect(result[1].name).toBe(DEFAULT_CUSTOM_THEME_NAME)
    expect(result[1].text).toBe('#ABCDEF')
  })

  it('caps the custom theme list and truncates long names', () => {
    const entries = Array.from({ length: MAX_CUSTOM_THEMES + 3 }, (_, index) => theme(`custom-theme-${index}`, { name: 'x'.repeat(80) }))
    const result = normalizeCustomThemes(entries)
    expect(result).toHaveLength(MAX_CUSTOM_THEMES)
    expect(result[0].name).toHaveLength(MAX_THEME_NAME)
    expect(normalizeCustomThemes(undefined)).toEqual([])
  })

  it('resolves the active theme to a builtin, an existing custom theme or the default', () => {
    const custom = [theme('custom-active-0001')]
    expect(normalizeTheme('emerald', custom)).toBe('emerald')
    expect(normalizeTheme('custom-active-0001', custom)).toBe('custom-active-0001')
    expect(normalizeTheme('custom-missing-0001', custom)).toBe(DEFAULT_THEME)
    expect(normalizeTheme('default', custom)).toBe(DEFAULT_THEME)
    expect(normalizeTheme(undefined, [])).toBe(DEFAULT_THEME)
    expect(DEFAULT_THEME).toBe('brass')
  })

  it('builds launcher CSS variables from a palette', () => {
    const brass = BUILTIN_THEMES.find((item) => item.id === 'brass')!.palette
    const vars = buildThemeVars(brass)
    expect(vars['--as-bg']).toBe('#0A3323')
    expect(vars['--as-bg-rgb']).toBe('10 51 35')
    expect(vars['--as-accent']).toBe('#EFBB55')
    expect(vars['--as-accent-rgb']).toBe('239 187 85')
    expect(vars['--as-accent-hi']).toBe('#FEE39F')
    expect(vars['--as-accent-hi-rgb']).toBe('254 227 159')
    expect(vars['--as-accent-deep']).toBe('#79380B')
    expect(vars['--as-accent-deep-rgb']).toBe('121 56 11')
    for (const [name, value] of Object.entries(vars)) {
      if (name.endsWith('-rgb')) expect(value, name).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/)
      else expect(value, name).toMatch(/^#[0-9A-F]{6}$/)
    }
    const custom = buildThemeVars({ background: '#102030', accent: '#F0A020', accentDeep: '#502010', text: '#F5F5F5' })
    expect(custom['--as-bg']).toBe('#102030')
    expect(custom['--as-accent']).toBe('#F0A020')
    expect(custom['--as-accent-hi']).toBe('#F5F5F5')
    expect(custom['--as-bg-deep']).not.toBe(custom['--as-bg'])
  })

  it('creates uniquely named custom themes cloned from a palette', () => {
    const first = createCustomTheme({ background: '#102030', accent: '#F0A020', accentDeep: '#502010', text: '#f5f5f5' }, [])
    expect(first.id).toMatch(/^custom-[A-Za-z0-9_-]{6,64}$/)
    expect(first.name).toBe(DEFAULT_CUSTOM_THEME_NAME)
    expect(first.text).toBe('#F5F5F5')
    const second = createCustomTheme(first, [first])
    expect(second.id).not.toBe(first.id)
    expect(second.name).toBe(`${DEFAULT_CUSTOM_THEME_NAME} 2`)
    expect(nextCustomThemeName([theme('custom-one-0001', { name: 'Моя тема' }), theme('custom-one-0002', { name: 'моя тема 2' })])).toBe('Моя тема 3')
    expect(createCustomThemeId()).not.toBe(createCustomThemeId())
  })

  it('exposes theme labels and palettes with safe fallbacks', () => {
    const custom = [theme('custom-palette-0001', { name: '  Неон  ', accent: '#00FFAA' })]
    expect(themeLabel('brass', custom)).toBe('Бронза')
    expect(themeLabel('custom-palette-0001', custom)).toBe('Неон')
    expect(themeLabel('custom-missing-0001', custom)).toBe(DEFAULT_CUSTOM_THEME_NAME)
    expect(themePalette('custom-palette-0001', custom).accent).toBe('#00FFAA')
    expect(themePalette('custom-missing-0001', custom)).toEqual(themePalette(DEFAULT_THEME, []))
  })
})
