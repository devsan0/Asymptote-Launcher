import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { Account, LauncherSettings } from '../../src/types/launcher'
import { DEFAULT_HERO_IMAGE, DEFAULT_HERO_SHADE, DEFAULT_HERO_TRANSPARENCY, normalizeCustomGallery, normalizeHeroImage, normalizeHeroShade, normalizeHeroTransparency } from '../../src/lib/galleryCatalog'
import { DEFAULT_THEME, normalizeCustomThemes, normalizeTheme } from '../../src/lib/themeCatalog'
import { normalizeVersionPresets } from '../../src/lib/versionPresets'
import { clampMemory } from './memory'
import { isLoaderKind, isLoaderVersion, isMinecraftVersion } from './versions'

const defaultSettings: LauncherSettings = {
  serverName: 'Asymptote',
  serverAddress: '',
  manifestUrl: 'https://raw.githubusercontent.com/devsan0/List-modpack-MCLauncher-1.21.1/main/manifest.json',
  downloadMods: true,
  minecraftVersion: '1.21.1',
  loader: 'neoforge',
  loaderVersion: '21.1.268',
  versionPresets: [],
  memoryGb: 8,
  autoConnect: false,
  closeOnLaunch: false,
  theme: DEFAULT_THEME,
  customThemes: [],
  showHeroArt: true,
  uiAnimations: true,
  heroImage: DEFAULT_HERO_IMAGE,
  heroShade: DEFAULT_HERO_SHADE,
  heroTransparency: DEFAULT_HERO_TRANSPARENCY,
  customGallery: [],
}

type SavedSettings = LauncherSettings & { neoForgeVersion?: string }

export function isPackConfigured(url: string) {
  const value = String(url || '').trim()
  return /^https:\/\//i.test(value) && !/OWNER\/REPO/i.test(value)
}

export function dataDir() {
  const dir = path.join(app.getPath('userData'), 'launcher-data')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Shared Minecraft root: libraries, assets, versions and installers. */
export function installDir() {
  const dir = path.join(app.getPath('userData'), 'minecraft')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Game directory (saves, configs, mods) for the selected build.
 * The original NeoForge 1.21.1 setup keeps using the legacy folder, while
 * every other Minecraft version / loader gets its own isolated folder so
 * incompatible mods do not break a freshly selected version.
 */
export function gameDir(settings: LauncherSettings = getSettings()) {
  if (settings.minecraftVersion === '1.21.1' && settings.loader === 'neoforge') return installDir()
  const safe = `${settings.minecraftVersion}-${settings.loader}`.replace(/[^A-Za-z0-9._-]+/g, '_')
  const dir = path.join(app.getPath('userData'), 'instances', safe)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function readSavedSettings(): Partial<SavedSettings> {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir(), 'settings.json'), 'utf8').replace(/^\uFEFF/, '')) as Partial<SavedSettings>
  } catch {
    return {}
  }
}

export function getSettings(): LauncherSettings {
  const raw = readSavedSettings()
  const value: SavedSettings = { ...defaultSettings, ...raw }
  const savedManifest = String(value.manifestUrl || '').trim()
  const loader = isLoaderKind(value.loader) ? value.loader : 'neoforge'
  const minecraftVersion = isMinecraftVersion(value.minecraftVersion) ? value.minecraftVersion : defaultSettings.minecraftVersion
  // Older builds stored only neoForgeVersion; migrate it into loaderVersion.
  // An explicitly saved empty loaderVersion means "latest available".
  const hasLoaderVersion = Object.prototype.hasOwnProperty.call(raw, 'loaderVersion')
  const legacyLoaderVersion = typeof value.neoForgeVersion === 'string' ? value.neoForgeVersion.trim() : ''
  let loaderVersion = typeof value.loaderVersion === 'string' ? value.loaderVersion.trim() : ''
  if (!hasLoaderVersion && loader === 'neoforge') loaderVersion = legacyLoaderVersion || defaultSettings.loaderVersion
  if (loader === 'vanilla' || (loaderVersion && !isLoaderVersion(loaderVersion))) loaderVersion = ''
  const customGallery = normalizeCustomGallery(value.customGallery)
  const customThemes = normalizeCustomThemes(value.customThemes)
  const versionPresets = normalizeVersionPresets(value.versionPresets)
  return {
    serverName: value.serverName || defaultSettings.serverName,
    serverAddress: value.serverAddress || '',
    // Older builds shipped an OWNER/REPO placeholder. Replace it with the
    // real public pack so a fresh install works without opening settings.
    manifestUrl: !savedManifest || /OWNER\/REPO/i.test(savedManifest) ? defaultSettings.manifestUrl : savedManifest,
    downloadMods: value.downloadMods !== false,
    minecraftVersion,
    loader,
    loaderVersion,
    versionPresets,
    memoryGb: clampMemory(value.memoryGb),
    autoConnect: value.autoConnect === true,
    closeOnLaunch: value.closeOnLaunch === true,
    theme: normalizeTheme(value.theme, customThemes),
    customThemes,
    showHeroArt: value.showHeroArt !== false,
    uiAnimations: value.uiAnimations !== false,
    heroImage: normalizeHeroImage(value.heroImage, customGallery),
    heroShade: normalizeHeroShade(value.heroShade),
    heroTransparency: normalizeHeroTransparency(value.heroTransparency),
    customGallery,
  }
}

export function saveSettings(input: LauncherSettings): LauncherSettings {
  const current = getSettings()
  const loader = isLoaderKind(input.loader) ? input.loader : 'neoforge'
  const minecraftVersion = String(input.minecraftVersion || '').trim()
  if (!isMinecraftVersion(minecraftVersion)) throw new Error('Укажите версию Minecraft, например 1.21.1.')
  let loaderVersion = String(input.loaderVersion || '').trim()
  if (loader === 'vanilla') loaderVersion = ''
  if (loaderVersion && !isLoaderVersion(loaderVersion)) throw new Error('Некорректная версия ядра.')
  const customGallery = normalizeCustomGallery(input.customGallery)
  const customThemes = normalizeCustomThemes(input.customThemes)
  const versionPresets = normalizeVersionPresets(input.versionPresets)
  const next: LauncherSettings = {
    ...current,
    ...input,
    minecraftVersion,
    loader,
    loaderVersion,
    versionPresets,
    serverName: String(input.serverName).trim().slice(0, 60) || 'Asymptote',
    serverAddress: String(input.serverAddress).trim().slice(0, 255),
    manifestUrl: String(input.manifestUrl).trim(),
    downloadMods: input.downloadMods !== false,
    memoryGb: clampMemory(input.memoryGb),
    theme: normalizeTheme(input.theme, customThemes),
    customThemes,
    showHeroArt: input.showHeroArt !== false,
    uiAnimations: input.uiAnimations !== false,
    heroImage: normalizeHeroImage(input.heroImage, customGallery),
    heroShade: normalizeHeroShade(input.heroShade),
    heroTransparency: normalizeHeroTransparency(input.heroTransparency),
    customGallery,
  }
  if (!next.manifestUrl.startsWith('https://')) throw new Error('Ссылка на manifest.json должна использовать HTTPS.')
  fs.writeFileSync(path.join(dataDir(), 'settings.json'), JSON.stringify(next, null, 2), { mode: 0o600 })
  return next
}

export function getAccount(): Account | null {
  try {
    const account = JSON.parse(fs.readFileSync(path.join(dataDir(), 'account.json'), 'utf8')) as Account
    return account.kind === 'offline' && account.name && account.uuid
      ? { kind: 'offline', name: account.name, uuid: account.uuid }
      : null
  } catch {
    return null
  }
}

export function saveOfflineAccount(name: string): Account {
  const clean = name.trim()
  if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) throw new Error('Ник: 3–16 символов, только латиница, цифры и _.')
  const account = { kind: 'offline' as const, name: clean, uuid: crypto.randomUUID() }
  fs.writeFileSync(path.join(dataDir(), 'account.json'), JSON.stringify(account, null, 2), { mode: 0o600 })
  return account
}

export function clearAccount() {
  fs.rmSync(path.join(dataDir(), 'account.json'), { force: true })
}
