import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { Client, Authenticator } from 'minecraft-launcher-core'
import type { GameLogEvent, LauncherSettings, LoaderKind, ProgressEvent } from '../../src/types/launcher'
import { getAccount, gameDir, installDir } from './store'
import { ensureJava } from './java'
import { ensureMinecraftLauncherProfile } from './minecraftProfile'
import { isLoaderVersion, listLoaderVersions } from './versions'

let running = false
let activeToken = ''
const emitLog = (event: GameLogEvent) => globalThis.broadcastLog?.(event)
const emitProgress = (event: ProgressEvent) => globalThis.broadcastProgress?.(event)

export function isGameRunning() { return running }

const LOADER_LABELS: Record<LoaderKind, string> = {
  vanilla: 'Vanilla',
  neoforge: 'NeoForge',
  forge: 'Forge',
  fabric: 'Fabric',
}

interface JvmArgument {
  rules?: Array<{ action?: string; os?: { name?: string } }>
  value?: string | string[]
}

interface LoaderVersionJson {
  arguments?: { jvm?: Array<string | JvmArgument> }
}

function ruleAllows(argument: JvmArgument): boolean {
  if (!argument.rules?.length) return true
  let allowed = true
  for (const rule of argument.rules) {
    if (rule.action === 'allow' && (!rule.os?.name || rule.os.name === 'windows')) allowed = true
    if (rule.action === 'disallow' && (!rule.os?.name || rule.os.name === 'windows')) allowed = false
  }
  return allowed
}

function versionJsonPath(versionId: string) {
  return path.join(installDir(), 'versions', versionId, `${versionId}.json`)
}

function loaderJvmArgs(versionId: string, gameDirectory: string): string[] {
  let json: LoaderVersionJson
  try {
    json = JSON.parse(fs.readFileSync(versionJsonPath(versionId), 'utf8')) as LoaderVersionJson
  } catch (error) {
    throw new Error(`Не удалось прочитать аргументы ${versionId}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const libraryDirectory = path.join(installDir(), 'libraries')
  const nativesDirectory = path.join(installDir(), 'natives', versionId)
  const raw = json.arguments?.jvm || []
  const args: string[] = []
  for (const entry of raw) {
    if (typeof entry === 'string') {
      args.push(entry)
      continue
    }
    if (!entry || typeof entry !== 'object' || !ruleAllows(entry)) continue
    if (Array.isArray(entry.value)) args.push(...entry.value)
    else if (entry.value) args.push(entry.value)
  }
  return args.map((arg) => arg
    .replaceAll('${library_directory}', libraryDirectory)
    .replaceAll('${classpath_separator}', ';')
    .replaceAll('${version_name}', versionId)
    .replaceAll('${assets_root}', path.join(installDir(), 'assets'))
    .replaceAll('${natives_directory}', nativesDirectory)
    .replaceAll('${game_directory}', gameDirectory))
}

async function download(url: string, target: string, label: string) {
  emitProgress({ phase: 'install', message: `Скачиваем ${label}…`, current: 0, total: 1, percent: 0 })
  const response = await fetch(url, {
    signal: AbortSignal.timeout(90_000),
    headers: { 'User-Agent': 'Asymptote-Launcher/1.2.3' },
  })
  if (!response.ok || !response.body) throw new Error(`${label} недоступен (HTTP ${response.status}).`)
  const temporary = `${target}.part`
  try {
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), fs.createWriteStream(temporary))
    await fs.promises.rename(temporary, target)
  } catch (error) {
    await fs.promises.rm(temporary, { force: true })
    throw error
  }
}

/** Installer-generated versions use a predictable id; also tolerate custom ids. */
function installedVersion(expected: string): string | null {
  if (fs.existsSync(versionJsonPath(expected))) return expected
  const root = path.join(installDir(), 'versions')
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const file = path.join(root, entry.name, `${entry.name}.json`)
      if (!fs.existsSync(file)) continue
      try {
        const json = JSON.parse(fs.readFileSync(file, 'utf8')) as { id?: string }
        if (json.id === expected) return entry.name
      } catch {
        // Ignore broken version files.
      }
    }
  } catch {
    // versions folder does not exist yet.
  }
  return null
}

async function resolveLoaderVersion(settings: LauncherSettings): Promise<string> {
  const requested = settings.loaderVersion.trim()
  if (isLoaderVersion(requested)) return requested
  emitProgress({ phase: 'install', message: `Определяем последнюю версию ${LOADER_LABELS[settings.loader]}…`, current: 0, total: 1, percent: 0 })
  let versions: string[] = []
  try {
    versions = await listLoaderVersions(settings.loader, settings.minecraftVersion)
  } catch (error) {
    throw new Error(`Не удалось получить список версий ${LOADER_LABELS[settings.loader]}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!versions.length) throw new Error(`${LOADER_LABELS[settings.loader]} не поддерживает Minecraft ${settings.minecraftVersion}.`)
  return versions[0]
}

async function ensureInstallerLoader(loader: 'neoforge' | 'forge', minecraftVersion: string, loaderVersion: string, java: string): Promise<string> {
  const expected = loader === 'neoforge' ? `neoforge-${loaderVersion}` : `${minecraftVersion}-forge-${loaderVersion}`
  const existing = installedVersion(expected)
  if (existing) return existing

  const cache = path.join(installDir(), 'installer-cache')
  await fs.promises.mkdir(cache, { recursive: true })
  ensureMinecraftLauncherProfile(installDir())
  const installerName = loader === 'neoforge'
    ? `neoforge-${loaderVersion}-installer.jar`
    : `forge-${minecraftVersion}-${loaderVersion}-installer.jar`
  const installer = path.join(cache, installerName)
  if (!fs.existsSync(installer)) {
    const url = loader === 'neoforge'
      ? `https://maven.neoforged.net/releases/net/neoforged/neoforge/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`
      : `https://maven.minecraftforge.net/net/minecraftforge/forge/${minecraftVersion}-${loaderVersion}/forge-${minecraftVersion}-${loaderVersion}-installer.jar`
    await download(url, installer, `${LOADER_LABELS[loader]} ${loaderVersion} Installer`)
  }
  emitProgress({ phase: 'install', message: `Устанавливаем Minecraft ${minecraftVersion} + ${LOADER_LABELS[loader]} ${loaderVersion}…`, current: 0, total: 1, percent: 35 })

  // Forge and NeoForge installers have slightly different CLI spellings.
  const runInstaller = (flag: string) => new Promise<{ code: number | null; errors: string }>((resolve, reject) => {
    const child = spawn(java, ['-jar', installer, flag, installDir()], { windowsHide: true })
    let errors = ''
    child.stdout.on('data', (data: Buffer) => emitLog({ type: 'info', text: data.toString(), time: new Date().toISOString() }))
    child.stderr.on('data', (data: Buffer) => { errors += data.toString(); emitLog({ type: 'stderr', text: data.toString(), time: new Date().toISOString() }) })
    child.on('error', reject)
    child.on('exit', (code) => resolve({ code, errors }))
  })

  const flags = loader === 'neoforge' ? ['--install-client', '--installClient'] : ['--installClient', '--install-client']
  let result = await runInstaller(flags[0])
  // Retry with the alternative spelling if the installer rejected the option.
  if (result.code !== 0 && /unknown|unrecognized|unrecognised|invalid option|not a valid option/i.test(result.errors)) {
    result = await runInstaller(flags[1])
  }
  const versionId = installedVersion(expected)
  if (result.code === 0 && versionId) return versionId
  throw new Error(`${LOADER_LABELS[loader]} Installer завершился с кодом ${result.code}. ${result.errors.slice(-1200)}`)
}

async function ensureFabric(minecraftVersion: string, loaderVersion: string): Promise<string> {
  const versionId = `fabric-loader-${loaderVersion}-${minecraftVersion}`
  if (fs.existsSync(versionJsonPath(versionId))) return versionId
  emitProgress({ phase: 'install', message: `Подготавливаем Fabric ${loaderVersion}…`, current: 0, total: 1, percent: 35 })
  const url = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(minecraftVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`
  const response = await fetch(url, {
    signal: AbortSignal.timeout(45_000),
    headers: { 'User-Agent': 'Asymptote-Launcher/1.2.3' },
  })
  if (!response.ok) throw new Error(`Fabric ${loaderVersion} недоступен для Minecraft ${minecraftVersion} (HTTP ${response.status}).`)
  const text = await response.text()
  try {
    JSON.parse(text)
  } catch {
    throw new Error('Fabric вернул некорректный профиль запуска.')
  }
  const directory = path.join(installDir(), 'versions', versionId)
  await fs.promises.mkdir(directory, { recursive: true })
  await fs.promises.writeFile(versionJsonPath(versionId), text, { mode: 0o600 })
  return versionId
}

async function ensureLoader(settings: LauncherSettings, java: string): Promise<string | null> {
  if (settings.loader === 'vanilla') return null
  const loaderVersion = await resolveLoaderVersion(settings)
  emitProgress({ phase: 'install', message: `Проверяем ${LOADER_LABELS[settings.loader]} ${loaderVersion}…`, current: 0, total: 1, percent: 20 })
  if (settings.loader === 'fabric') return ensureFabric(settings.minecraftVersion, loaderVersion)
  return ensureInstallerLoader(settings.loader, settings.minecraftVersion, loaderVersion, java)
}

export async function launchGame(settings: LauncherSettings) {
  if (running) throw new Error('Minecraft уже запущен.')
  const account = getAccount()
  if (!account) throw new Error('Сначала выберите профиль игрока.')
  const java = await ensureJava(emitProgress, settings.minecraftVersion)
  running = true
  globalThis.broadcastGameState?.(true)
  try {
    const directory = gameDir(settings)
    const versionId = await ensureLoader(settings, java)
    const jvmArgs = versionId ? loaderJvmArgs(versionId, directory) : []
    const authorization = await Authenticator.getAuth(account.name)
    activeToken = authorization.access_token
    emitProgress({ phase: 'launch', message: 'Подготавливаем файлы Minecraft…', current: 0, total: 1, percent: 75 })
    const launcher = new Client()
    const debugTail: string[] = []
    launcher.on('debug', (text: string) => {
      const raw = String(text)
      const line = activeToken ? raw.split(activeToken).join('[ТОКЕН СКРЫТ]') : raw
      debugTail.push(line)
      if (debugTail.length > 40) debugTail.shift()
      emitLog({ type: 'info', text: line, time: new Date().toISOString() })
    })
    launcher.on('data', (text: string) => emitLog({ type: 'stdout', text: String(text), time: new Date().toISOString() }))
    launcher.on('progress', (progress: { type?: string; task?: number; total?: number }) => {
      const current = Number(progress.task || 0)
      const total = Math.max(1, Number(progress.total || 1))
      emitProgress({ phase: 'launch', message: `Загрузка компонентов${progress.type ? `: ${progress.type}` : '…'}`, current, total, percent: Math.round(current / total * 100) })
    })
    launcher.on('error', (error: Error) => emitLog({ type: 'error', text: error.message, time: new Date().toISOString() }))
    launcher.on('close', (code: number) => {
      running = false
      activeToken = ''
      globalThis.broadcastGameState?.(false)
      emitLog({ type: code === 0 ? 'info' : 'error', text: `Minecraft завершил работу с кодом ${code}.`, time: new Date().toISOString() })
    })
    const child = await launcher.launch({
      root: installDir(),
      version: { number: settings.minecraftVersion, type: 'release', ...(versionId ? { custom: versionId } : {}) },
      javaPath: java,
      authorization,
      memory: { min: `${Math.min(2, settings.memoryGb)}G`, max: `${settings.memoryGb}G` },
      customArgs: jvmArgs,
      overrides: { gameDirectory: directory, cwd: directory, maxSockets: 4 },
      quickPlay: settings.autoConnect && settings.serverAddress ? { type: 'multiplayer', identifier: settings.serverAddress } : undefined,
      timeout: 60_000,
    })
    // MCLC swallows launch errors and returns null. Surface the real reason
    // instead of reporting a successful start and hiding the launcher.
    if (!child) {
      const details = debugTail.slice(-8).join('\n')
      throw new Error(`Minecraft не запустился.${details ? `\n${details}` : ' Подробности в журнале.'}`)
    }
    emitProgress({ phase: 'game', message: 'Minecraft запущен', current: 1, total: 1, percent: 100 })
  } catch (error) {
    running = false
    activeToken = ''
    globalThis.broadcastGameState?.(false)
    throw error
  }
}
