import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import type { ProgressEvent } from '../../src/types/launcher'
import { dataDir } from './store'

const exec = promisify(execFile)

const RUNTIME_INDEX = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'
const RUNTIME_COMPONENT = 'java-runtime-delta'
const RUNTIME_PLATFORM = 'windows-x64'
const REQUIRED_MAJOR = 21

type Emit = (event: ProgressEvent) => void

interface RuntimeFile {
  type: string
  downloads?: {
    raw?: { url: string; sha1: string; size: number }
  }
}

interface RuntimeManifest {
  files: Record<string, RuntimeFile>
}

interface RuntimeIndex {
  [platform: string]: {
    [component: string]: Array<{ manifest?: { url?: string } }>
  }
}

function managedRuntimeDir() {
  return path.join(dataDir(), 'runtime', RUNTIME_COMPONENT)
}

export function managedJavaPath() {
  return path.join(managedRuntimeDir(), 'bin', 'java.exe')
}

async function javaMajor(candidate: string): Promise<number | null> {
  try {
    const { stdout, stderr } = await exec(candidate, ['-version'], { timeout: 8000, windowsHide: true })
    const output = `${stdout}\n${stderr}`
    const match = output.match(/version "(\d+)(?:\.|")/)
    if (!match) return null
    const major = Number(match[1])
    // Minecraft 1.21.1 needs a 64-bit Java 21+ runtime.
    if (major < REQUIRED_MAJOR || !/64-Bit/i.test(output)) return null
    return major
  } catch {
    return null
  }
}

async function findJavaUnder(root: string, depth: number, found: string[], budget: { left: number }) {
  if (depth < 0 || budget.left <= 0) return
  let entries
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (budget.left-- <= 0) return
    const full = path.join(root, entry.name)
    if (entry.isFile() && entry.name.toLowerCase() === 'java.exe' && path.basename(path.dirname(full)).toLowerCase() === 'bin') {
      found.push(full)
      continue
    }
    if (entry.isDirectory() && !entry.name.startsWith('.') && !['node_modules', 'cache', 'caches'].includes(entry.name.toLowerCase())) {
      await findJavaUnder(full, depth - 1, found, budget)
    }
  }
}

async function installedJavaCandidates(): Promise<string[]> {
  const local = process.env.LOCALAPPDATA || ''
  const roaming = process.env.APPDATA || ''
  const roots: Array<[string, number]> = [
    ['C:\\Program Files\\Java', 3],
    ['C:\\Program Files\\Eclipse Adoptium', 3],
    ['C:\\Program Files\\Microsoft', 2],
    ['C:\\Program Files\\Zulu', 3],
    ['C:\\Program Files\\BellSoft', 3],
    ['C:\\Program Files\\Amazon Corretto', 3],
    [local ? path.join(local, 'Programs') : '', 4],
    [roaming ? path.join(roaming, '.minecraft', 'runtime') : '', 7],
    [local ? path.join(local, 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime') : '', 7],
  ]
  const found: string[] = []
  const budget = { left: 1200 }
  for (const [root, depth] of roots) {
    if (!root) continue
    try {
      const stat = await fs.promises.stat(root)
      if (stat.isFile()) found.push(root)
      else if (stat.isDirectory()) await findJavaUnder(root, depth, found, budget)
    } catch {
      // Not installed.
    }
  }
  return found
}

export async function detectJava(): Promise<string | null> {
  const candidates: string[] = []
  const add = (value: string) => {
    if (value && !candidates.includes(value)) candidates.push(value)
  }

  if (process.env.JAVA_HOME) add(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'))
  add(managedJavaPath())
  for (const candidate of await installedJavaCandidates()) add(candidate)
  add('java')

  for (const candidate of candidates) {
    if (candidate !== 'java' && !fs.existsSync(candidate)) continue
    if (await javaMajor(candidate)) return candidate
  }
  return null
}

async function fetchJson<T>(url: string, timeout = 30_000): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': 'Asymptote-Launcher/1.1' },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`)
  return await response.json() as T
}

function safeJoin(root: string, relative: string) {
  const target = path.resolve(root, ...relative.split('/'))
  const normalizedRoot = `${path.resolve(root)}${path.sep}`
  if (!target.startsWith(normalizedRoot)) throw new Error(`Некорректный путь Java: ${relative}`)
  return target
}

async function sha1File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1')
    fs.createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')))
  })
}

async function sha1Matches(file: string, expected: string) {
  try {
    return await sha1File(file) === expected.toLowerCase()
  } catch {
    return false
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

async function downloadRuntime(emit: Emit) {
  emit({ phase: 'install', message: 'Java 21 не найдена — скачиваем среду выполнения…', current: 0, total: 1, percent: 0 })

  const index = await fetchJson<RuntimeIndex>(RUNTIME_INDEX)
  const entry = index[RUNTIME_PLATFORM]?.[RUNTIME_COMPONENT]?.[0]
  if (!entry?.manifest?.url) throw new Error('Mojang не вернул ссылку на Java 21 для Windows x64.')

  const manifest = await fetchJson<RuntimeManifest>(entry.manifest.url)
  const root = managedRuntimeDir()
  await fs.promises.mkdir(root, { recursive: true })

  const files = Object.entries(manifest.files || {}).filter(([, file]) => file.type === 'file' && file.downloads?.raw?.url)
  const totalBytes = files.reduce((sum, [, file]) => sum + Number(file.downloads?.raw?.size || 0), 0)
  let completedBytes = 0

  await mapLimit(files, 6, async ([relative, file]) => {
    const raw = file.downloads!.raw!
    const target = safeJoin(root, relative)

    if (!await sha1Matches(target, raw.sha1)) {
      await fs.promises.mkdir(path.dirname(target), { recursive: true })
      const temporary = `${target}.part`
      try {
        const response = await fetch(raw.url, {
          signal: AbortSignal.timeout(120_000),
          headers: { 'User-Agent': 'Asymptote-Launcher/1.1' },
        })
        if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}: ${relative}`)
        const hash = crypto.createHash('sha1')
        const reader = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
        reader.on('data', (chunk: Buffer) => hash.update(chunk))
        await pipeline(reader, fs.createWriteStream(temporary))
        if (hash.digest('hex') !== raw.sha1.toLowerCase()) throw new Error(`Контрольная сумма Java не совпала: ${relative}`)
        await fs.promises.rename(temporary, target)
      } catch (error) {
        await fs.promises.rm(temporary, { force: true })
        throw error
      }
    }

    completedBytes += Number(raw.size || 0)
    emit({
      phase: 'install',
      message: 'Скачиваем Java 21…',
      current: completedBytes,
      total: Math.max(totalBytes, 1),
      percent: totalBytes ? Math.round(completedBytes / totalBytes * 100) : 0,
    })
  })
}

export async function ensureJava(emit: Emit): Promise<string> {
  const found = await detectJava()
  if (found) return found

  await downloadRuntime(emit)
  const installed = await detectJava()
  if (!installed) throw new Error('Java 21 скачана, но не запускается. Перезапустите лаунчер или установите Java 21 вручную.')
  return installed
}
