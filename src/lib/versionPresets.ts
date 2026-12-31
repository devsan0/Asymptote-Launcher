import type { LauncherSettings, LoaderKind, VersionPreset } from '../types/launcher'

export const MAX_VERSION_PRESETS = 10
export const MAX_VERSION_PRESET_NAME = 28
export const DEFAULT_VERSION_PRESET_NAME = 'Мой набор'

const PRESET_ID = /^preset-[A-Za-z0-9_-]{6,64}$/
const LOADERS: LoaderKind[] = ['vanilla', 'neoforge', 'forge', 'fabric']
const MINECRAFT_VERSION = /^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$/
const LOADER_VERSION = /^[A-Za-z0-9._+-]{1,40}$/

function isLoaderKind(value: unknown): value is LoaderKind {
  return typeof value === 'string' && (LOADERS as string[]).includes(value)
}

export function createVersionPresetId(): string {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `preset-${suffix}`
}

export function normalizeVersionPresets(value: unknown): VersionPreset[] {
  if (!Array.isArray(value)) return []
  const result: VersionPreset[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Partial<VersionPreset>
    if (typeof item.id !== 'string' || !PRESET_ID.test(item.id) || seen.has(item.id)) continue
    if (!isLoaderKind(item.loader)) continue
    const minecraftVersion = typeof item.minecraftVersion === 'string' ? item.minecraftVersion.trim() : ''
    if (!MINECRAFT_VERSION.test(minecraftVersion)) continue
    let loaderVersion = typeof item.loaderVersion === 'string' ? item.loaderVersion.trim() : ''
    if (item.loader === 'vanilla' || (loaderVersion && !LOADER_VERSION.test(loaderVersion))) loaderVersion = ''
    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim().slice(0, MAX_VERSION_PRESET_NAME)
      : DEFAULT_VERSION_PRESET_NAME
    result.push({ id: item.id, name, minecraftVersion, loader: item.loader, loaderVersion })
    seen.add(item.id)
    if (result.length >= MAX_VERSION_PRESETS) break
  }
  return result
}

export function nextVersionPresetName(existing: VersionPreset[], base = DEFAULT_VERSION_PRESET_NAME): string {
  const taken = new Set(existing.map((preset) => preset.name.trim().toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  let index = 2
  while (taken.has(`${base} ${index}`.toLowerCase())) index += 1
  return `${base} ${index}`
}

export function versionPresetMatches(preset: Pick<VersionPreset, 'minecraftVersion' | 'loader' | 'loaderVersion'>, settings: Pick<LauncherSettings, 'minecraftVersion' | 'loader' | 'loaderVersion'>): boolean {
  return preset.minecraftVersion === settings.minecraftVersion
    && preset.loader === settings.loader
    && preset.loaderVersion === settings.loaderVersion
}

export function findActiveVersionPreset(presets: VersionPreset[], settings: Pick<LauncherSettings, 'minecraftVersion' | 'loader' | 'loaderVersion'>): VersionPreset | undefined {
  return presets.find((preset) => versionPresetMatches(preset, settings))
}

/** Saves the currently selected versions as a new preset unless the same combo already exists. */
export function createVersionPreset(settings: Pick<LauncherSettings, 'minecraftVersion' | 'loader' | 'loaderVersion'>, existing: VersionPreset[]): VersionPreset | null {
  if (existing.length >= MAX_VERSION_PRESETS) return null
  if (findActiveVersionPreset(existing, settings)) return null
  return {
    id: createVersionPresetId(),
    name: nextVersionPresetName(existing),
    minecraftVersion: settings.minecraftVersion,
    loader: settings.loader,
    loaderVersion: settings.loader === 'vanilla' ? '' : settings.loaderVersion,
  }
}
