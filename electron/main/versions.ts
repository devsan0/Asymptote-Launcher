import type { LoaderKind, MinecraftVersionInfo } from '../../src/types/launcher'

const MOJANG_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const NEOFORGE_MAVEN_URL = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'
const FORGE_MAVEN_URL = 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml'
const FABRIC_LOADER_URL = 'https://meta.fabricmc.net/v2/versions/loader'

const CACHE_TTL = 10 * 60_000
const cache = new Map<string, { at: number; value: unknown }>()

export const LOADERS: LoaderKind[] = ['vanilla', 'neoforge', 'forge', 'fabric']

export function isLoaderKind(value: unknown): value is LoaderKind {
  return typeof value === 'string' && (LOADERS as string[]).includes(value)
}

export function isMinecraftVersion(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$/.test(value)
}

async function fetchText(url: string, timeout = 20_000): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': 'Asymptote-Launcher/1.2.3' },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`)
  return await response.text()
}

async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T
}

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.value as T
  const value = await load()
  cache.set(key, { at: Date.now(), value })
  return value
}

interface MojangManifest {
  versions?: Array<{ id?: string; type?: string; releaseTime?: string }>
}

/** Minecraft 1.12.2 is the oldest version the launcher offers. */
export const MINECRAFT_MIN_VERSION = '1.12.2'

export function compareMinecraftVersions(a: string, b: string): number {
  const left = (a.match(/\d+/g) || []).map(Number)
  const right = (b.match(/\d+/g) || []).map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0)
    if (diff) return diff
  }
  return 0
}

export async function listMinecraftVersions(): Promise<MinecraftVersionInfo[]> {
  return cached('minecraft', async () => {
    const manifest = await fetchJson<MojangManifest>(MOJANG_MANIFEST_URL)
    const versions = (manifest.versions || [])
      .filter((entry): entry is { id: string; type: string; releaseTime?: string } => Boolean(entry?.id)
        && entry.type === 'release'
        && compareMinecraftVersions(entry.id as string, MINECRAFT_MIN_VERSION) >= 0)
      .map((entry) => ({ id: entry.id, type: entry.type, releaseTime: entry.releaseTime || '' }))
    if (!versions.length) throw new Error('Mojang не вернул список версий Minecraft.')
    return versions
  })
}

function compareVersions(a: string, b: string): number {
  const left = a.split(/[.+-]/).map(Number)
  const right = b.split(/[.+-]/).map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (right[index] || 0) - (left[index] || 0)
    if (diff) return diff
  }
  return 0
}

/** NeoForge versions are derived from the Minecraft version: 1.21.1 -> 21.1.x. */
export function neoForgePrefix(minecraftVersion: string): string {
  if (minecraftVersion === '1.20.1') return '47'
  const parts = minecraftVersion.split('.')
  if (parts[0] === '1' && parts.length >= 3) return `${parts[1]}.${parts[2]}`
  if (parts[0] === '1' && parts.length === 2) return `${parts[1]}.0`
  return parts.slice(0, 2).join('.')
}

async function neoForgeVersions(minecraftVersion: string): Promise<string[]> {
  const xml = await fetchText(NEOFORGE_MAVEN_URL)
  const prefix = `${neoForgePrefix(minecraftVersion)}.`
  const matching = [...xml.matchAll(/<version>\s*([^<\s]+)\s*<\/version>/g)]
    .map((match) => match[1])
    .filter((version) => /^\d+(?:\.\d+){1,3}(?:[-+][A-Za-z0-9.+_-]+)?$/.test(version) && version.startsWith(prefix))
  // Prefer stable builds; fall back to the beta list when a new Minecraft
  // version only has prereleases so far.
  const stable = matching.filter((version) => /^\d+(?:\.\d+){1,3}$/.test(version))
  return (stable.length ? stable : matching).sort(compareVersions)
}

async function forgeVersions(minecraftVersion: string): Promise<string[]> {
  const xml = await fetchText(FORGE_MAVEN_URL)
  // Forge versions look like "1.21.1-52.0.1" or "26.3-66.1.8".
  const prefix = `${minecraftVersion}-`
  return [...xml.matchAll(/<version>\s*([^<\s]+)\s*<\/version>/g)]
    .map((match) => match[1])
    .filter((version) => /^\d+(?:\.\d+){1,3}-\d+(?:\.\d+){1,3}$/.test(version) && version.startsWith(prefix))
    .map((version) => version.slice(prefix.length))
    .sort(compareVersions)
}

interface FabricLoader {
  loader?: {
    version?: string
    stable?: boolean
  }
}

async function fabricVersions(minecraftVersion: string): Promise<string[]> {
  const list = await fetchJson<FabricLoader[]>(`${FABRIC_LOADER_URL}/${encodeURIComponent(minecraftVersion)}`)
  const versions = list
    .filter((entry): entry is FabricLoader & { loader: { version: string; stable?: boolean } } => Boolean(entry?.loader?.version))
    .sort((a, b) => Number(Boolean(b.loader.stable)) - Number(Boolean(a.loader.stable)))
    .map((entry) => entry.loader.version)
  return versions
}

export async function listLoaderVersions(loader: LoaderKind, minecraftVersion: string): Promise<string[]> {
  if (!isLoaderKind(loader)) throw new Error('Неизвестное ядро. Доступны: Vanilla, NeoForge, Forge, Fabric.')
  if (!isMinecraftVersion(minecraftVersion)) throw new Error('Некорректная версия Minecraft.')
  if (loader === 'vanilla') return []
  return cached(`loader:${loader}:${minecraftVersion}`, async () => {
    if (loader === 'neoforge') return neoForgeVersions(minecraftVersion)
    if (loader === 'forge') return forgeVersions(minecraftVersion)
    return fabricVersions(minecraftVersion)
  })
}

export function isLoaderVersion(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._+-]{1,40}$/.test(value)
}
