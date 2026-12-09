import path from 'node:path'
import type { ManagedFile, PackManifest } from '../../src/types/launcher'
import { isLoaderKind, isMinecraftVersion } from './versions'

const allowedRoots = new Set(['mods', 'config', 'defaultconfigs', 'resourcepacks', 'shaderpacks'])
const hex64 = /^[a-f0-9]{64}$/i

export function validateManagedPath(input: string): string {
  if (!input || input.length > 240 || input.includes('\\') || input.includes('\0')) throw new Error('Некорректный путь файла сборки.')
  const normalized = path.posix.normalize(input)
  const parts = normalized.split('/')
  if (normalized !== input || normalized.startsWith('/') || normalized.includes('..') || parts.length < 2 || !allowedRoots.has(parts[0])) {
    throw new Error(`Запрещённый путь в манифесте: ${input}`)
  }
  if (parts.some((part) => !part || part === '.' || part === '..' || /[<>:"|?*]/.test(part))) throw new Error(`Небезопасное имя файла: ${input}`)
  return normalized
}

export function parseManifest(value: unknown): PackManifest {
  if (!value || typeof value !== 'object') throw new Error('manifest.json должен содержать JSON-объект.')
  const raw = value as Record<string, unknown>
  if (raw.schemaVersion !== 1) throw new Error('Манифест использует неподдерживаемую версию схемы.')
  if (!isMinecraftVersion(raw.minecraftVersion)) throw new Error('В манифесте указана некорректная версия Minecraft.')
  if (typeof raw.packName !== 'string' || typeof raw.packVersion !== 'string') throw new Error('В манифесте не хватает метаданных сборки.')
  if (raw.loader !== undefined && !isLoaderKind(raw.loader)) throw new Error('В манифесте указано неизвестное ядро.')
  if (!Array.isArray(raw.files) || raw.files.length > 5000) throw new Error('Некорректный список файлов сборки.')
  const loader = isLoaderKind(raw.loader) ? raw.loader : 'neoforge'
  const legacyLoaderVersion = typeof raw.neoForgeVersion === 'string' ? raw.neoForgeVersion : undefined
  const loaderVersion = typeof raw.loaderVersion === 'string' ? raw.loaderVersion : legacyLoaderVersion
  const seen = new Set<string>()
  const files = raw.files.map((entry): ManagedFile => {
    if (!entry || typeof entry !== 'object') throw new Error('Некорректная запись файла.')
    const file = entry as Record<string, unknown>
    const filePath = validateManagedPath(String(file.path || ''))
    if (seen.has(filePath)) throw new Error(`Файл повторяется в манифесте: ${filePath}`)
    seen.add(filePath)
    if (typeof file.url !== 'string' || !file.url.startsWith('https://')) throw new Error(`Для ${filePath} нужна HTTPS-ссылка.`)
    if (typeof file.sha256 !== 'string' || !hex64.test(file.sha256)) throw new Error(`Некорректный SHA-256: ${filePath}`)
    const size = Number(file.size)
    if (!Number.isSafeInteger(size) || size < 0 || size > 2_000_000_000) throw new Error(`Некорректный размер: ${filePath}`)
    return { path: filePath, url: file.url, sha256: file.sha256.toLowerCase(), size }
  })
  return {
    schemaVersion: 1,
    packName: raw.packName.slice(0, 100),
    packVersion: raw.packVersion.slice(0, 60),
    minecraftVersion: raw.minecraftVersion,
    loader,
    loaderVersion,
    neoForgeVersion: loader === 'neoforge' ? loaderVersion : legacyLoaderVersion,
    changelog: typeof raw.changelog === 'string' ? raw.changelog.slice(0, 5000) : undefined,
    files,
  }
}
