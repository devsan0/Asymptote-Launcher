import type { Account, LauncherApi, LauncherSettings, LoaderKind, MinecraftVersionInfo, PackEntry, ProgressEvent, SyncReport } from '../types/launcher'
import { DEFAULT_HERO_IMAGE, DEFAULT_HERO_SHADE, DEFAULT_HERO_TRANSPARENCY, normalizeCustomGallery, normalizeHeroImage, normalizeHeroShade, normalizeHeroTransparency } from './galleryCatalog'
import { DEFAULT_THEME, normalizeCustomThemes, normalizeTheme } from './themeCatalog'
import { normalizeVersionPresets } from './versionPresets'

const defaults: LauncherSettings = {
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

function normalizeSettings(value: Partial<LauncherSettings>): LauncherSettings {
  const customGallery = normalizeCustomGallery(value.customGallery)
  const customThemes = normalizeCustomThemes(value.customThemes)
  return {
    ...defaults,
    ...value,
    downloadMods: value.downloadMods !== false,
    versionPresets: normalizeVersionPresets(value.versionPresets),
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

const minecraftVersions: MinecraftVersionInfo[] = [
  '26.4', '26.3', '26.2', '1.21.4', '1.21.1', '1.21', '1.20.6', '1.20.4', '1.20.1',
  '1.19.4', '1.18.2', '1.16.5', '1.12.2',
].map((id) => ({ id, type: 'release', releaseTime: '2024-01-01T00:00:00+00:00' }))

const loaderVersions: Record<LoaderKind, Record<string, string[]>> = {
  vanilla: {},
  neoforge: {
    '1.21.4': ['21.4.132', '21.4.131'], '1.21.1': ['21.1.268', '21.1.216', '21.1.180'],
    '1.20.6': ['20.6.119'], '1.20.4': ['20.4.237'], '1.20.1': ['47.2.0'],
  },
  forge: {
    '1.21.4': ['54.0.16', '54.0.15'], '1.21.1': ['52.1.21', '52.1.20'], '1.20.1': ['47.2.0'],
    '1.16.5': ['36.2.39'], '1.12.2': ['14.23.5.2860'],
  },
  fabric: {
    '1.21.4': ['0.16.9', '0.16.8'], '1.21.1': ['0.16.9', '0.16.8'], '1.20.6': ['0.16.9'],
    '1.20.1': ['0.16.9'], '1.19.4': ['0.16.9'], '1.18.2': ['0.16.9'], '1.16.5': ['0.16.9'],
  },
}

const listeners = {
  progress: new Set<(event: ProgressEvent) => void>(),
  log: new Set<(event: { type: 'info' | 'stdout' | 'stderr' | 'error'; text: string; time: string }) => void>(),
  state: new Set<(running: boolean) => void>(),
}

let running = false
let synced = false
let settings: LauncherSettings = normalizeSettings(JSON.parse(localStorage.getItem('mc-settings') || '{}') as LauncherSettings)
let account: Account | null = JSON.parse(localStorage.getItem('mc-account') || 'null')
let mockMods: PackEntry[] = [
  { path: 'mods/create.jar', name: 'create', size: 21_200_000, enabled: true },
  { path: 'mods/auroras.jar', name: 'auroras', size: 18_400_000, enabled: true },
  { path: 'mods/sodium-neoforge-0.8.13+mc1.21.1.jar', name: 'sodium-neoforge-0.8.13+mc1.21.1', size: 1_292_934, enabled: true },
]

const report = (status: SyncReport['status']): SyncReport => {
  const pendingFiles = synced ? [] : [
    { path: 'mods/auroras.jar', url: 'https://github.com/', sha256: '0'.repeat(64), size: 18_400_000 },
    { path: 'mods/create.jar', url: 'https://github.com/', sha256: '0'.repeat(64), size: 21_200_000 },
    { path: 'config/server.toml', url: 'https://github.com/', sha256: '0'.repeat(64), size: 2_100 },
  ]
  const files = settings.downloadMods ? pendingFiles : pendingFiles.filter((file) => !file.path.startsWith('mods/'))
  return {
    status, packName: 'Серверная сборка', packVersion: synced ? '1.4.0' : '1.3.2', minecraftVersion: '1.21.1', loader: 'neoforge',
    totalFiles: 184,
    changedFiles: files.length, removedFiles: synced || !settings.downloadMods ? 0 : 1, totalBytes: 842_000_000,
    changedBytes: files.reduce((sum, file) => sum + file.size, 0),
    entries: mockMods.map((mod) => ({ ...mod })),
    files,
  }
}

function progress(phase: ProgressEvent['phase'], message: string, percent: number, fileName?: string) {
  const event = { phase, message, percent, current: percent, total: 100, fileName }
  listeners.progress.forEach((listener) => listener(event))
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const mockLauncher: LauncherApi = {
  async getSnapshot() { return { settings, account, appVersion: '1.2.12', gameRunning: running, installDir: 'Доступно в desktop-версии', totalMemoryGb: 16, maxMemoryGb: 16 } },
  async saveSettings(next) {
    const saved = normalizeSettings({ ...next, memoryGb: Math.min(16, Math.max(2, next.memoryGb)) })
    try { localStorage.setItem('mc-settings', JSON.stringify(saved)) } catch { throw new Error('Не удалось сохранить настройки: в хранилище браузера не хватает места для картинок галереи.') }
    settings = saved
    return this.getSnapshot()
  },
  async loginOffline(name) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('Ник: 3–16 символов, только латиница, цифры и _.')
    account = { kind: 'offline', name, uuid: crypto.randomUUID() }; localStorage.setItem('mc-account', JSON.stringify(account)); return account
  },
  async logout() { account = null; localStorage.removeItem('mc-account') },
  async checkPack() { progress('verify', 'Проверка завершена', 100); await wait(650); return report(synced ? 'current' : 'updates') },
  async syncPack() {
    const downloads = settings.downloadMods ? ['mods/create.jar', 'mods/auroras.jar', 'config/server.toml'] : ['config/server.toml']
    for (const [index, file] of downloads.entries()) {
      progress('download', `Загрузка: ${file.split('/').pop()}`, 18 + index * 25, file); await wait(450)
    }
    synced = true; progress('verify', 'Сборка синхронизирована', 100); return report('synced')
  },
  async launchGame() {
    if (!account) throw new Error('Сначала выберите профиль игрока.')
    await this.syncPack()
    progress('install', `Minecraft ${settings.minecraftVersion} + ${settings.loader} готовы`, 86); await wait(650)
    progress('game', 'Minecraft запущен', 100); running = true; listeners.state.forEach((listener) => listener(true))
    listeners.log.forEach((listener) => listener({ type: 'info', text: '[Предпросмотр] Игровой процесс запущен в демонстрационном режиме.', time: new Date().toISOString() }))
    setTimeout(() => { running = false; listeners.state.forEach((listener) => listener(false)) }, 12000)
  },
  async openInstallFolder() { throw new Error('Папка игры доступна в desktop-версии.') },
  async setModEnabled(path, enabled) {
    mockMods = mockMods.map((mod) => mod.path === path ? { ...mod, enabled } : mod)
    synced = false
  },
  async openExternal(url) { window.open(url, '_blank', 'noopener,noreferrer') },
  async installUpdate() { return false },
  async listMinecraftVersions() { return minecraftVersions },
  async listLoaderVersions(loader, minecraftVersion) {
    await wait(120)
    return loaderVersions[loader]?.[minecraftVersion] || []
  },
  onProgress(callback) { listeners.progress.add(callback); return () => listeners.progress.delete(callback) },
  onLog(callback) { listeners.log.add(callback); return () => listeners.log.delete(callback) },
  onGameState(callback) { listeners.state.add(callback); return () => listeners.state.delete(callback) },
  onUpdateStatus() { return () => {} },
}
