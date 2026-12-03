import type { Account, LauncherApi, LauncherSettings, PackEntry, ProgressEvent, SyncReport } from '../types/launcher'

const defaults: LauncherSettings = {
  serverName: 'Asymptote',
  serverAddress: '',
  manifestUrl: 'https://raw.githubusercontent.com/devsan0/List-modpack-MCLauncher-1.21.1/main/manifest.json',
  minecraftVersion: '1.21.1',
  neoForgeVersion: '21.1.268',
  memoryGb: 8,
  autoConnect: false,
  closeOnLaunch: false,
}

const listeners = {
  progress: new Set<(event: ProgressEvent) => void>(),
  log: new Set<(event: { type: 'info' | 'stdout' | 'stderr' | 'error'; text: string; time: string }) => void>(),
  state: new Set<(running: boolean) => void>(),
}

let running = false
let synced = false
let settings: LauncherSettings = { ...defaults, ...JSON.parse(localStorage.getItem('mc-settings') || '{}') }
let account: Account | null = JSON.parse(localStorage.getItem('mc-account') || 'null')
let mockMods: PackEntry[] = [
  { path: 'mods/create.jar', name: 'create', size: 21_200_000, enabled: true },
  { path: 'mods/auroras.jar', name: 'auroras', size: 18_400_000, enabled: true },
  { path: 'mods/sodium-neoforge-0.8.13+mc1.21.1.jar', name: 'sodium-neoforge-0.8.13+mc1.21.1', size: 1_292_934, enabled: true },
]

const report = (status: SyncReport['status']): SyncReport => ({
  status, packName: 'Серверная сборка', packVersion: synced ? '1.4.0' : '1.3.2', totalFiles: 184,
  changedFiles: synced ? 0 : 4, removedFiles: synced ? 0 : 1, totalBytes: 842_000_000,
  changedBytes: synced ? 0 : 48_600_000,
  entries: mockMods.map((mod) => ({ ...mod })),
  files: synced ? [] : [
    { path: 'mods/auroras.jar', url: 'https://github.com/', sha256: '0'.repeat(64), size: 18_400_000 },
    { path: 'mods/create.jar', url: 'https://github.com/', sha256: '0'.repeat(64), size: 21_200_000 },
    { path: 'config/server.toml', url: 'https://github.com/', sha256: '0'.repeat(64), size: 2_100 },
  ],
})

function progress(phase: ProgressEvent['phase'], message: string, percent: number, fileName?: string) {
  const event = { phase, message, percent, current: percent, total: 100, fileName }
  listeners.progress.forEach((listener) => listener(event))
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const mockLauncher: LauncherApi = {
  async getSnapshot() { return { settings, account, appVersion: '1.2.2', gameRunning: running, installDir: 'Доступно в desktop-версии', totalMemoryGb: 16, maxMemoryGb: 16 } },
  async saveSettings(next) { settings = { ...next, memoryGb: Math.min(16, Math.max(2, next.memoryGb)) }; localStorage.setItem('mc-settings', JSON.stringify(settings)); return this.getSnapshot() },
  async loginOffline(name) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('Ник: 3–16 символов, только латиница, цифры и _.')
    account = { kind: 'offline', name, uuid: crypto.randomUUID() }; localStorage.setItem('mc-account', JSON.stringify(account)); return account
  },
  async logout() { account = null; localStorage.removeItem('mc-account') },
  async checkPack() { progress('verify', 'Проверка завершена', 100); await wait(650); return report(synced ? 'current' : 'updates') },
  async syncPack() {
    for (const [index, name] of ['create.jar', 'auroras.jar', 'server.toml'].entries()) {
      progress('download', `Загрузка: ${name}`, 18 + index * 25, `mods/${name}`); await wait(450)
    }
    synced = true; progress('verify', 'Сборка синхронизирована', 100); return report('synced')
  },
  async launchGame() {
    if (!account) throw new Error('Сначала выберите профиль игрока.')
    await this.syncPack()
    progress('install', 'Minecraft 1.21.1 + NeoForge готовы', 86); await wait(650)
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
  onProgress(callback) { listeners.progress.add(callback); return () => listeners.progress.delete(callback) },
  onLog(callback) { listeners.log.add(callback); return () => listeners.log.delete(callback) },
  onGameState(callback) { listeners.state.add(callback); return () => listeners.state.delete(callback) },
}
