import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { dataDir, gameDir } from './store'
import { parseManifest, validateManagedPath } from './validation'
import type { LoaderKind, ManagedFile, PackEntry, PackManifest, ProgressEvent, SyncReport } from '../../src/types/launcher'

type Emit = (event: Omit<ProgressEvent, 'percent'> & { percent?: number }) => void
interface ManagedState { files: Record<string, string> }

export interface PackTarget {
  minecraftVersion: string
  loader: LoaderKind
}

export class PackCompatibilityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PackCompatibilityError'
  }
}

const LOADER_LABELS: Record<LoaderKind, string> = {
  vanilla: 'Vanilla',
  neoforge: 'NeoForge',
  forge: 'Forge',
  fabric: 'Fabric',
}

const DISABLED_SUFFIX = '.disabled'

function statePath() { return path.join(dataDir(), 'managed-files.json') }
function readState(): ManagedState {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')) as ManagedState } catch { return { files: {} } }
}
function localPath(relative: string) { return path.join(gameDir(), ...validateManagedPath(relative).split('/')) }

function assertCompatible(manifest: PackManifest, target?: PackTarget) {
  if (!target) return
  if (manifest.minecraftVersion !== target.minecraftVersion) {
    throw new PackCompatibilityError(`Сборка собрана для Minecraft ${manifest.minecraftVersion}, а выбрана ${target.minecraftVersion}.`)
  }
  if (manifest.loader !== target.loader) {
    throw new PackCompatibilityError(`Сборка собрана для ${LOADER_LABELS[manifest.loader]}, а выбрано ${LOADER_LABELS[target.loader]}.`)
  }
}
function disabledPath(relative: string) { return `${localPath(relative)}${DISABLED_SUFFIX}` }

export function packEntries(manifest: PackManifest): PackEntry[] {
  return manifest.files
    .filter((file) => file.path.startsWith('mods/') && /\.jar$/i.test(file.path))
    .map((file) => ({
      path: file.path,
      name: path.basename(file.path).replace(/\.jar$/i, ''),
      size: file.size,
      enabled: !fs.existsSync(disabledPath(file.path)),
    }))
}

export async function setModEnabled(relative: string, enabled: boolean) {
  const filePath = validateManagedPath(String(relative))
  if (!filePath.startsWith('mods/') || !/\.jar$/i.test(filePath)) {
    throw new Error('Включать и выключать можно только моды из папки mods.')
  }
  const target = localPath(filePath)
  const disabled = `${target}${DISABLED_SUFFIX}`
  if (enabled) {
    if (!fs.existsSync(disabled)) return
    const stat = await fs.promises.stat(disabled)
    if (stat.size === 0) {
      await fs.promises.rm(disabled, { force: true })
      return
    }
    await fs.promises.rm(target, { force: true })
    await fs.promises.rename(disabled, target)
    return
  }
  if (fs.existsSync(target)) {
    await fs.promises.rm(disabled, { force: true })
    await fs.promises.rename(target, disabled)
    return
  }
  if (!fs.existsSync(disabled)) {
    // Disable a mod before its first download; the marker prevents sync from
    // installing it until the player turns it back on.
    await fs.promises.mkdir(path.dirname(target), { recursive: true })
    await fs.promises.writeFile(disabled, '')
  }
}

export async function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    fs.createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')))
  })
}

async function fetchChecked(url: string, timeout = 30_000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'Asymptote-Launcher/1.1' } })
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`)
    return response
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Превышено время ожидания GitHub.')
    throw error
  } finally { clearTimeout(timer) }
}

export async function fetchManifest(url: string): Promise<PackManifest> {
  const response = await fetchChecked(url)
  const length = Number(response.headers.get('content-length') || 0)
  if (length > 5_000_000) throw new Error('manifest.json слишком большой.')
  const text = await response.text()
  if (text.length > 5_000_000) throw new Error('manifest.json слишком большой.')
  try { return parseManifest(JSON.parse(text)) } catch (error) {
    if (error instanceof SyntaxError) throw new Error('GitHub вернул некорректный JSON. Проверьте ссылку на raw manifest.json.')
    throw error
  }
}

async function needsUpdate(file: ManagedFile): Promise<boolean> {
  const target = localPath(file.path)
  // A disabled mod stays on disk as <name>.jar.disabled and must not be
  // re-downloaded or re-enabled by the pack synchronizer.
  if (fs.existsSync(`${target}${DISABLED_SUFFIX}`)) return false
  try {
    const stat = await fs.promises.stat(target)
    if (!stat.isFile()) return true
    if (stat.size !== file.size) return true
    return await sha256File(target) !== file.sha256
  } catch { return true }
}

function report(manifest: PackManifest, changed: ManagedFile[], removedFiles: number, status: SyncReport['status']): SyncReport {
  return {
    status,
    packName: manifest.packName,
    packVersion: manifest.packVersion,
    minecraftVersion: manifest.minecraftVersion,
    loader: manifest.loader,
    totalFiles: manifest.files.length,
    changedFiles: changed.length,
    removedFiles,
    totalBytes: manifest.files.reduce((sum, file) => sum + file.size, 0),
    changedBytes: changed.reduce((sum, file) => sum + file.size, 0),
    files: changed,
    entries: packEntries(manifest),
  }
}

async function orphanedFiles(manifest: PackManifest) {
  const expected = new Set(manifest.files.map((file) => file.path))
  return Object.keys(readState().files).filter((file) => !expected.has(file))
}

/** Mod jars on disk that are not part of the current manifest. */
async function unlistedMods(manifest: PackManifest): Promise<string[]> {
  const expected = new Set(
    manifest.files
      .filter((file) => file.path.startsWith('mods/') && /\.jar$/i.test(file.path))
      .map((file) => file.path.toLowerCase()),
  )
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(path.join(gameDir(), 'mods'), { withFileTypes: true })
  } catch {
    return []
  }
  const result: string[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const lower = entry.name.toLowerCase()
    let baseName = ''
    if (lower.endsWith('.jar')) baseName = entry.name
    else if (lower.endsWith(`.jar${DISABLED_SUFFIX}`)) baseName = entry.name.slice(0, -DISABLED_SUFFIX.length)
    else continue
    if (!expected.has(`mods/${baseName}`.toLowerCase())) result.push(`mods/${entry.name}`)
  }
  return result.sort()
}

async function cleanupPlan(manifest: PackManifest) {
  const managedOrphans = await orphanedFiles(manifest)
  const extraMods = await unlistedMods(manifest)
  return { managedOrphans, extraMods, count: new Set([...managedOrphans, ...extraMods]).size }
}

export async function checkPack(url: string, emit: Emit, target?: PackTarget): Promise<SyncReport> {
  emit({ phase: 'manifest', message: 'Проверяем манифест GitHub…', current: 0, total: 1 })
  const manifest = await fetchManifest(url)
  assertCompatible(manifest, target)
  emit({ phase: 'verify', message: 'Сверяем локальные файлы…', current: 0, total: manifest.files.length })
  const changed: ManagedFile[] = []
  for (let index = 0; index < manifest.files.length; index += 1) {
    const file = manifest.files[index]
    if (await needsUpdate(file)) changed.push(file)
    emit({ phase: 'verify', message: 'Сверяем локальные файлы…', current: index + 1, total: manifest.files.length, fileName: path.basename(file.path) })
  }
  const removed = (await cleanupPlan(manifest)).count
  return report(manifest, changed, removed, changed.length || removed ? 'updates' : 'current')
}

async function download(file: ManagedFile, onBytes: (bytes: number) => void): Promise<void> {
  const target = localPath(file.path)
  await fs.promises.mkdir(path.dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.part`
  try {
    const response = await fetchChecked(file.url, 90_000)
    if (!response.body) throw new Error('Пустой ответ при скачивании.')
    const reader = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
    const hash = crypto.createHash('sha256')
    let bytes = 0
    reader.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      hash.update(chunk)
      onBytes(chunk.length)
      if (bytes > file.size + 1024 || bytes > 2_000_000_000) reader.destroy(new Error('Файл превысил размер из манифеста.'))
    })
    await pipeline(reader, fs.createWriteStream(temporary, { mode: 0o600 }))
    if (bytes !== file.size || hash.digest('hex') !== file.sha256) throw new Error(`Контрольная сумма не совпала: ${file.path}`)
    await fs.promises.rename(temporary, target)
  } catch (error) {
    await fs.promises.rm(temporary, { force: true })
    throw error
  }
}

async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let index = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++]
      await worker(current)
    }
  })
  await Promise.all(workers)
}

export async function syncPack(url: string, emit: Emit, target?: PackTarget): Promise<SyncReport> {
  const initial = await checkPack(url, emit, target)
  const manifest = await fetchManifest(url)
  const changed = manifest.files.filter((file) => initial.files.some((candidate) => candidate.path === file.path))
  let completedBytes = 0
  let completedFiles = 0
  await mapLimit(changed, 4, async (file) => {
    emit({ phase: 'download', message: `Загрузка: ${path.basename(file.path)}`, current: completedFiles, total: changed.length, fileName: file.path })
    let lastBytes = 0
    await download(file, (bytes) => {
      completedBytes += bytes
      lastBytes += bytes
      emit({ phase: 'download', message: `Загрузка: ${path.basename(file.path)}`, current: completedBytes, total: Math.max(initial.changedBytes, 1), fileName: file.path })
    })
    if (lastBytes !== file.size) throw new Error(`Неполная загрузка: ${file.path}`)
    completedFiles += 1
  })
  const state = readState()
  const nextFiles: Record<string, string> = {}
  for (const file of manifest.files) nextFiles[file.path] = file.sha256
  const plan = await cleanupPlan(manifest)
  for (const relative of plan.managedOrphans) {
    if (state.files[relative]) {
      await fs.promises.rm(localPath(relative), { force: true })
      await fs.promises.rm(`${localPath(relative)}${DISABLED_SUFFIX}`, { force: true })
    }
  }
  for (const relative of plan.extraMods) {
    await fs.promises.rm(localPath(relative), { force: true })
  }
  await fs.promises.writeFile(statePath(), JSON.stringify({ files: nextFiles } satisfies ManagedState, null, 2), { mode: 0o600 })
  emit({ phase: 'verify', message: 'Сборка синхронизирована', current: 1, total: 1 })
  return report(manifest, changed, plan.count, 'synced')
}
