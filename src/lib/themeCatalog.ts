import type { BuiltinTheme, CustomTheme, CustomThemeId, LauncherTheme } from '../types/launcher'

export interface ThemePalette {
  background: string
  accent: string
  accentDeep: string
  text: string
}

export interface BuiltinThemeInfo {
  id: BuiltinTheme
  label: string
  palette: ThemePalette
}

export const DEFAULT_THEME: BuiltinTheme = 'brass'
export const DEFAULT_CUSTOM_THEME_NAME = 'Моя тема'
export const MAX_CUSTOM_THEMES = 8
export const MAX_THEME_NAME = 28

export const BUILTIN_THEMES: BuiltinThemeInfo[] = [
  { id: 'brass', label: 'Бронза', palette: { background: '#0A3323', accent: '#EFBB55', accentDeep: '#79380B', text: '#FEE39F' } },
  { id: 'emerald', label: 'Изумруд', palette: { background: '#06231B', accent: '#4FD88A', accentDeep: '#145C3A', text: '#D8FFE5' } },
  { id: 'sapphire', label: 'Лазурит', palette: { background: '#0A2238', accent: '#64B5F6', accentDeep: '#1B4F86', text: '#DCEFFF' } },
  { id: 'crimson', label: 'Багрец', palette: { background: '#2A1318', accent: '#F08A6A', accentDeep: '#8C2F2A', text: '#FFE0D6' } },
]

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/
const CUSTOM_THEME_ID = /^custom-[A-Za-z0-9_-]{6,64}$/
const BASE_PALETTE = BUILTIN_THEMES[0].palette

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value)
}

export function normalizeHex(value: unknown, fallback: string): string {
  const source = isHexColor(value) ? value : isHexColor(fallback) ? fallback : '#000000'
  return source.toUpperCase()
}

export function hexToRgb(hex: string): [number, number, number] {
  const safe = normalizeHex(hex, '#000000')
  return [
    parseInt(safe.slice(1, 3), 16),
    parseInt(safe.slice(3, 5), 16),
    parseInt(safe.slice(5, 7), 16),
  ]
}

export function rgbTriplet(hex: string): string {
  return hexToRgb(hex).join(' ')
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

function mixHex(from: string, to: string, weightTo: number): string {
  const a = hexToRgb(from)
  const b = hexToRgb(to)
  return rgbToHex([0, 1, 2].map((index) => a[index] + (b[index] - a[index]) * weightTo) as [number, number, number])
}

function scaleHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex)
  return rgbToHex([r * factor, g * factor, b * factor])
}

function paletteOf(theme: Partial<ThemePalette> | null | undefined): ThemePalette {
  return {
    background: normalizeHex(theme?.background, BASE_PALETTE.background),
    accent: normalizeHex(theme?.accent, BASE_PALETTE.accent),
    accentDeep: normalizeHex(theme?.accentDeep, BASE_PALETTE.accentDeep),
    text: normalizeHex(theme?.text, BASE_PALETTE.text),
  }
}

/** Builds every CSS custom property used by the launcher from the four palette colors. */
export function buildThemeVars(palette: ThemePalette): Record<string, string> {
  const { background: bg, accent, accentDeep, text } = paletteOf(palette)
  const bgDeep = scaleHex(bg, 0.62)
  const bgInput = scaleHex(bg, 0.64)
  const bgShade = scaleHex(bg, 0.46)
  const muted = mixHex(text, bg, 0.3)
  const faint = mixHex(muted, bg, 0.38)
  const faint2 = mixHex(muted, faint, 0.5)
  const ink900 = mixHex(bg, text, 0.05)
  const ink850 = mixHex(bg, text, 0.1)
  const ink800 = mixHex(bg, text, 0.16)
  return {
    '--ink-950': bg,
    '--ink-900': ink900,
    '--ink-850': ink850,
    '--ink-800': ink800,
    '--text': text,
    '--muted': muted,
    '--faint': faint,
    '--lime': accent,
    '--lime-ink': bg,
    '--moss': faint,
    '--as-bg': bg,
    '--as-bg-rgb': rgbTriplet(bg),
    '--as-bg-deep': bgDeep,
    '--as-bg-deep-rgb': rgbTriplet(bgDeep),
    '--as-bg-input': bgInput,
    '--as-bg-input-rgb': rgbTriplet(bgInput),
    '--as-bg-shade': bgShade,
    '--as-bg-shade-rgb': rgbTriplet(bgShade),
    '--as-accent': accent,
    '--as-accent-rgb': rgbTriplet(accent),
    '--as-accent-hi': text,
    '--as-accent-hi-rgb': rgbTriplet(text),
    '--as-accent-deep': accentDeep,
    '--as-accent-deep-rgb': rgbTriplet(accentDeep),
    '--as-muted': muted,
    '--as-muted-rgb': rgbTriplet(muted),
    '--as-faint': faint,
    '--as-faint-rgb': rgbTriplet(faint),
    '--as-faint-2': faint2,
    '--as-faint-2-rgb': rgbTriplet(faint2),
  }
}

export function isBuiltinTheme(value: unknown): value is BuiltinTheme {
  return typeof value === 'string' && BUILTIN_THEMES.some((theme) => theme.id === value)
}

export function isCustomThemeId(value: unknown): value is CustomThemeId {
  return typeof value === 'string' && CUSTOM_THEME_ID.test(value)
}

export function createCustomThemeId(): CustomThemeId {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `custom-${suffix}`
}

export function normalizeCustomThemes(value: unknown): CustomTheme[] {
  if (!Array.isArray(value)) return []
  const result: CustomTheme[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Partial<CustomTheme>
    if (!isCustomThemeId(item.id) || seen.has(item.id)) continue
    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim().slice(0, MAX_THEME_NAME)
      : DEFAULT_CUSTOM_THEME_NAME
    const palette = paletteOf(item)
    result.push({ id: item.id, name, ...palette })
    seen.add(item.id)
    if (result.length >= MAX_CUSTOM_THEMES) break
  }
  return result
}

export function normalizeTheme(value: unknown, customThemes: CustomTheme[]): LauncherTheme {
  if (isBuiltinTheme(value)) return value
  if (isCustomThemeId(value) && customThemes.some((theme) => theme.id === value)) return value
  return DEFAULT_THEME
}

export function builtinThemePalette(id: BuiltinTheme): ThemePalette {
  const theme = BUILTIN_THEMES.find((item) => item.id === id) || BUILTIN_THEMES[0]
  return { ...theme.palette }
}

export function findCustomTheme(theme: LauncherTheme, customThemes: CustomTheme[]): CustomTheme | undefined {
  return customThemes.find((item) => item.id === theme)
}

export function themePalette(theme: LauncherTheme, customThemes: CustomTheme[]): ThemePalette {
  if (isBuiltinTheme(theme)) return builtinThemePalette(theme)
  const custom = findCustomTheme(theme, customThemes)
  if (custom) return paletteOf(custom)
  return builtinThemePalette(DEFAULT_THEME)
}

export function themeLabel(theme: LauncherTheme, customThemes: CustomTheme[]): string {
  if (isBuiltinTheme(theme)) return BUILTIN_THEMES.find((item) => item.id === theme)?.label || theme
  const custom = findCustomTheme(theme, customThemes)
  return custom?.name.trim() || DEFAULT_CUSTOM_THEME_NAME
}

export function nextCustomThemeName(existing: CustomTheme[], base = DEFAULT_CUSTOM_THEME_NAME): string {
  const taken = new Set(existing.map((theme) => theme.name.trim().toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  let index = 2
  while (taken.has(`${base} ${index}`.toLowerCase())) index += 1
  return `${base} ${index}`
}

/** Creates a new custom theme cloned from the given palette and appends it to the list. */
export function createCustomTheme(palette: ThemePalette, existing: CustomTheme[]): CustomTheme {
  return {
    id: createCustomThemeId(),
    name: nextCustomThemeName(existing),
    ...paletteOf(palette),
  }
}
