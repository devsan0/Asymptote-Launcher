export type AccountKind = 'offline'

export type LoaderKind = 'vanilla' | 'neoforge' | 'forge' | 'fabric'

export type BuiltinTheme = 'brass' | 'emerald' | 'sapphire' | 'crimson'
export type CustomThemeId = `custom-${string}`
export type LauncherTheme = BuiltinTheme | CustomThemeId

export interface Account {
  kind: AccountKind
  name: string
  uuid: string
}

export interface CustomGalleryImage {
  id: string
  name: string
  dataUrl: string
}

export interface CustomTheme {
  id: CustomThemeId
  name: string
  background: string
  accent: string
  accentDeep: string
  text: string
}

export interface VersionPreset {
  id: string
  name: string
  minecraftVersion: string
  loader: LoaderKind
  loaderVersion: string
}

export interface LauncherSettings {
  serverName: string
  serverAddress: string
  manifestUrl: string
  downloadMods: boolean
  minecraftVersion: string
  loader: LoaderKind
  loaderVersion: string
  versionPresets: VersionPreset[]
  memoryGb: number
  autoConnect: boolean
  closeOnLaunch: boolean
  theme: LauncherTheme
  customThemes: CustomTheme[]
  showHeroArt: boolean
  uiAnimations: boolean
  heroImage: string
  heroShade: number
  heroTransparency: number
  customGallery: CustomGalleryImage[]
}

export interface MinecraftVersionInfo {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha' | string
  releaseTime: string
}

export interface ManagedFile {
  path: string
  url: string
  sha256: string
  size: number
}

export interface PackEntry {
  path: string
  name: string
  size: number
  enabled: boolean
}

export interface PackManifest {
  schemaVersion: 1
  packName: string
  packVersion: string
  minecraftVersion: string
  loader: LoaderKind
  loaderVersion?: string
  neoForgeVersion?: string
  changelog?: string
  files: ManagedFile[]
}

export interface SyncReport {
  status: 'current' | 'updates' | 'synced'
  packName: string
  packVersion: string
  minecraftVersion: string
  loader: LoaderKind
  totalFiles: number
  changedFiles: number
  removedFiles: number
  totalBytes: number
  changedBytes: number
  files: ManagedFile[]
  entries: PackEntry[]
}

export interface LauncherSnapshot {
  settings: LauncherSettings
  account: Account | null
  appVersion: string
  gameRunning: boolean
  installDir: string
  totalMemoryGb: number
  maxMemoryGb: number
}

export interface ProgressEvent {
  phase: 'manifest' | 'verify' | 'download' | 'install' | 'launch' | 'game'
  message: string
  current: number
  total: number
  percent: number
  fileName?: string
}

export type GameLogType = 'info' | 'stdout' | 'stderr' | 'error'

export interface GameLogEvent {
  type: GameLogType
  text: string
  time: string
}

export interface UpdateStatusEvent {
  state: 'downloading' | 'downloaded'
  version?: string
  percent?: number
}

export interface LauncherApi {
  getSnapshot(): Promise<LauncherSnapshot>
  saveSettings(settings: LauncherSettings): Promise<LauncherSnapshot>
  loginOffline(name: string): Promise<Account>
  logout(): Promise<void>
  checkPack(): Promise<SyncReport>
  syncPack(): Promise<SyncReport>
  launchGame(): Promise<void>
  openInstallFolder(): Promise<void>
  setModEnabled(path: string, enabled: boolean): Promise<void>
  openExternal(url: string): Promise<void>
  installUpdate(): Promise<boolean>
  listMinecraftVersions(): Promise<MinecraftVersionInfo[]>
  listLoaderVersions(loader: LoaderKind, minecraftVersion: string): Promise<string[]>
  onProgress(callback: (event: ProgressEvent) => void): () => void
  onLog(callback: (event: GameLogEvent) => void): () => void
  onGameState(callback: (running: boolean) => void): () => void
  onUpdateStatus(callback: (event: UpdateStatusEvent) => void): () => void
}
