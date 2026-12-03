import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { Client, Authenticator } from 'minecraft-launcher-core'
import type { GameLogEvent, LauncherSettings, ProgressEvent } from '../../src/types/launcher'
import { getAccount, installDir } from './store'
import { ensureJava } from './java'
import { ensureMinecraftLauncherProfile } from './minecraftProfile'

let running = false
let activeToken = ''
const emitLog = (event: GameLogEvent) => globalThis.broadcastLog?.(event)
const emitProgress = (event: ProgressEvent) => globalThis.broadcastProgress?.(event)

export function isGameRunning() { return running }

interface JvmArgument {
  rules?: Array<{ action?: string; os?: { name?: string } }>
  value?: string | string[]
}

interface NeoForgeVersionJson {
  arguments?: { jvm?: Array<string | JvmArgument> }
}

function ruleAllows(argument: JvmArgument): boolean {
  if (!argument.rules?.length) return true
  let allowed = true
  for (const rule of argument.rules) {
    const matchesOs = !rule.os?.name || rule.os.name === 'windows'
    if (rule.action === 'allow' && matchesOs) allowed = true
    if (rule.action === 'disallow' && matchesOs) allowed = false
  }
  return allowed
}

function neoForgeJvmArgs(versionId: string): string[] {
  const file = path.join(installDir(), 'versions', versionId, `${versionId}.json`)
  let json: NeoForgeVersionJson
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8')) as NeoForgeVersionJson
  } catch (error) {
    throw new Error(`Не удалось прочитать аргументы NeoForge: ${error instanceof Error ? error.message : String(error)}`)
  }
  const libraryDirectory = path.join(installDir(), 'libraries')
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
    .replaceAll('${game_directory}', installDir()))
}

async function ensureNeoForge(settings: LauncherSettings, java: string) {
  const versionId = `neoforge-${settings.neoForgeVersion}`
  const versionJson = path.join(installDir(), 'versions', versionId, `${versionId}.json`)
  if (fs.existsSync(versionJson)) return versionId
  const cache = path.join(installDir(), 'installer-cache')
  await fs.promises.mkdir(cache, { recursive: true })
  ensureMinecraftLauncherProfile(installDir())
  const installer = path.join(cache, `neoforge-${settings.neoForgeVersion}-installer.jar`)
  if (!fs.existsSync(installer)) {
    const url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${settings.neoForgeVersion}/neoforge-${settings.neoForgeVersion}-installer.jar`
    emitProgress({ phase: 'install', message: 'Скачиваем NeoForge Installer…', current: 0, total: 1, percent: 0 })
    const response = await fetch(url, { signal: AbortSignal.timeout(90_000) })
    if (!response.ok || !response.body) throw new Error(`NeoForge Installer недоступен (HTTP ${response.status}). Проверьте версию ${settings.neoForgeVersion}.`)
    const temporary = `${installer}.part`
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), fs.createWriteStream(temporary))
    await fs.promises.rename(temporary, installer)
  }
  emitProgress({ phase: 'install', message: 'Устанавливаем Minecraft 1.21.1 + NeoForge…', current: 0, total: 1, percent: 35 })
  await new Promise<void>((resolve, reject) => {
    const child = spawn(java, ['-jar', installer, '--install-client', installDir()], { windowsHide: true })
    let errors = ''
    child.stdout.on('data', (data: Buffer) => emitLog({ type: 'info', text: data.toString(), time: new Date().toISOString() }))
    child.stderr.on('data', (data: Buffer) => { errors += data.toString(); emitLog({ type: 'stderr', text: data.toString(), time: new Date().toISOString() }) })
    child.on('error', reject)
    child.on('exit', (code) => code === 0 && fs.existsSync(versionJson) ? resolve() : reject(new Error(`NeoForge Installer завершился с кодом ${code}. ${errors.slice(-1200)}`)))
  })
  return versionId
}

export async function launchGame(settings: LauncherSettings) {
  if (running) throw new Error('Minecraft уже запущен.')
  const account = getAccount()
  if (!account) throw new Error('Сначала выберите профиль игрока.')
  const java = await ensureJava(emitProgress)
  running = true
  globalThis.broadcastGameState?.(true)
  try {
    const versionId = await ensureNeoForge(settings, java)
    const jvmArgs = neoForgeJvmArgs(versionId)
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
      version: { number: '1.21.1', type: 'release', custom: versionId },
      javaPath: java,
      authorization,
      memory: { min: `${Math.min(2, settings.memoryGb)}G`, max: `${settings.memoryGb}G` },
      customArgs: jvmArgs,
      overrides: { gameDirectory: installDir(), cwd: installDir(), maxSockets: 4 },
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
