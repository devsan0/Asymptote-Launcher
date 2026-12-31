import { beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

const testRoot = path.join(os.tmpdir(), `mc-launcher-test-${process.pid}`)
vi.mock('electron', () => ({ app: { getPath: () => testRoot } }))
import { checkPack, setModEnabled, syncPack } from '../electron/main/sync'

const content = Buffer.from('neo-forge-test-mod')
const hash = crypto.createHash('sha256').update(content).digest('hex')
const manifest = {
  schemaVersion: 1, packName: 'Test', packVersion: '1.0.0', minecraftVersion: '1.21.1', neoForgeVersion: '21.1.216',
  files: [{ path: 'mods/test.jar', url: 'https://cdn.test/test.jar', sha256: hash, size: content.length }],
}

describe('GitHub pack synchronization', () => {
  beforeEach(() => {
    fs.rmSync(path.join(testRoot, 'launcher-data'), { recursive: true, force: true })
    fs.rmSync(path.join(testRoot, 'minecraft'), { recursive: true, force: true })
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const value = String(url)
      if (value.endsWith('manifest.json')) return new Response(JSON.stringify(manifest), { status: 200 })
      if (value.endsWith('test.jar')) return new Response(content, { status: 200 })
      return new Response('missing', { status: 404 })
    }))
  })
  it('downloads only missing files and verifies SHA-256', async () => {
    const emit = vi.fn()
    const first = await checkPack('https://cdn.test/manifest.json', emit)
    expect(first.changedFiles).toBe(1)
    await syncPack('https://cdn.test/manifest.json', emit)
    expect(fs.readFileSync(path.join(testRoot, 'minecraft', 'mods', 'test.jar')).equals(content)).toBe(true)
    const second = await checkPack('https://cdn.test/manifest.json', emit)
    expect(second.status).toBe('current')
    expect(second.changedFiles).toBe(0)
  })
  it('pulls config files from the manifest together with mods', async () => {
    const config = Buffer.from('difficulty=hard\n')
    const configHash = crypto.createHash('sha256').update(config).digest('hex')
    const withConfig = {
      ...manifest,
      files: [
        ...manifest.files,
        { path: 'config/server.toml', url: 'https://cdn.test/config/server.toml', sha256: configHash, size: config.length },
        { path: 'config/nested/tree.json', url: 'https://cdn.test/config/nested/tree.json', sha256: configHash, size: config.length },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const value = String(url)
      if (value.endsWith('manifest.json')) return new Response(JSON.stringify(withConfig), { status: 200 })
      if (value.endsWith('test.jar')) return new Response(content, { status: 200 })
      if (value.endsWith('server.toml') || value.endsWith('tree.json')) return new Response(config, { status: 200 })
      return new Response('missing', { status: 404 })
    }))
    const first = await checkPack('https://cdn.test/manifest.json', vi.fn())
    expect(first.changedFiles).toBe(3)
    const report = await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(report.status).toBe('synced')
    expect(fs.readFileSync(path.join(testRoot, 'minecraft', 'config', 'server.toml'), 'utf8')).toBe('difficulty=hard\n')
    expect(fs.readFileSync(path.join(testRoot, 'minecraft', 'config', 'nested', 'tree.json'), 'utf8')).toBe('difficulty=hard\n')
    expect(report.entries.map((entry) => entry.path)).toEqual(['mods/test.jar'])
    const second = await checkPack('https://cdn.test/manifest.json', vi.fn())
    expect(second.status).toBe('current')
  })
  it('updates changed configs and removes orphaned managed configs only', async () => {
    const config = Buffer.from('old=1\n')
    const configHash = crypto.createHash('sha256').update(config).digest('hex')
    const baseFiles = [
      ...manifest.files,
      { path: 'config/server.toml', url: 'https://cdn.test/config/server.toml', sha256: configHash, size: config.length },
    ]
    let files = baseFiles
    let servedConfig = config
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const value = String(url)
      if (value.endsWith('manifest.json')) return new Response(JSON.stringify({ ...manifest, files }), { status: 200 })
      if (value.endsWith('test.jar')) return new Response(content, { status: 200 })
      if (value.endsWith('server.toml')) return new Response(servedConfig, { status: 200 })
      return new Response('missing', { status: 404 })
    }))
    await syncPack('https://cdn.test/manifest.json', vi.fn())
    const configPath = path.join(testRoot, 'minecraft', 'config', 'server.toml')
    expect(fs.readFileSync(configPath, 'utf8')).toBe('old=1\n')
    const playerConfig = path.join(testRoot, 'minecraft', 'config', 'player.toml')
    fs.writeFileSync(playerConfig, 'keep=1\n')

    const updated = Buffer.from('new=2\n')
    servedConfig = updated
    const updatedHash = crypto.createHash('sha256').update(updated).digest('hex')
    files = [
      ...manifest.files,
      { path: 'config/server.toml', url: 'https://cdn.test/config/server.toml', sha256: updatedHash, size: updated.length },
    ]
    const check = await checkPack('https://cdn.test/manifest.json', vi.fn())
    expect(check.changedFiles).toBe(1)
    expect(check.files.map((file) => file.path)).toEqual(['config/server.toml'])
    await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(fs.readFileSync(configPath, 'utf8')).toBe('new=2\n')

    files = manifest.files
    const removed = await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(removed.removedFiles).toBe(1)
    expect(fs.existsSync(configPath)).toBe(false)
    expect(fs.readFileSync(playerConfig, 'utf8')).toBe('keep=1\n')
  })
  it('removes only launcher-managed orphans and preserves player mods', async () => {
    const data = path.join(testRoot, 'launcher-data')
    const mods = path.join(testRoot, 'minecraft', 'mods')
    fs.mkdirSync(data, { recursive: true })
    fs.mkdirSync(mods, { recursive: true })
    fs.writeFileSync(path.join(data, 'managed-files.json'), JSON.stringify({ files: { 'mods/old.jar': 'old-hash' } }))
    fs.writeFileSync(path.join(mods, 'old.jar'), 'old')
    fs.writeFileSync(path.join(mods, 'player-mod.jar'), 'keep')
    fs.writeFileSync(path.join(mods, 'player-disabled.jar.disabled'), 'keep-disabled')
    fs.writeFileSync(path.join(mods, 'player-notes.txt'), 'keep-notes')
    const check = await checkPack('https://cdn.test/manifest.json', vi.fn())
    expect(check.removedFiles).toBe(1)
    const result = await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(fs.existsSync(path.join(mods, 'old.jar'))).toBe(false)
    expect(fs.readFileSync(path.join(mods, 'player-mod.jar'), 'utf8')).toBe('keep')
    expect(fs.readFileSync(path.join(mods, 'player-disabled.jar.disabled'), 'utf8')).toBe('keep-disabled')
    expect(fs.readFileSync(path.join(mods, 'player-notes.txt'), 'utf8')).toBe('keep-notes')
    expect(fs.readFileSync(path.join(mods, 'test.jar')).equals(content)).toBe(true)
    expect(result.removedFiles).toBe(1)
    const second = await checkPack('https://cdn.test/manifest.json', vi.fn())
    expect(second.status).toBe('current')
    expect(second.removedFiles).toBe(0)
  })
  it('does not corrupt an existing file when the download hash is wrong', async () => {
    const target = path.join(testRoot, 'minecraft', 'mods', 'test.jar')
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, 'known-good')
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => String(url).endsWith('manifest.json') ? new Response(JSON.stringify(manifest)) : new Response('tampered')))
    await expect(syncPack('https://cdn.test/manifest.json', vi.fn())).rejects.toThrow(/сумма/)
    expect(fs.readFileSync(target, 'utf8')).toBe('known-good')
  })
  it('disables a downloaded mod without re-downloading it', async () => {
    const target = path.join(testRoot, 'minecraft', 'mods', 'test.jar')
    await syncPack('https://cdn.test/manifest.json', vi.fn())
    await setModEnabled('mods/test.jar', false)
    expect(fs.existsSync(target)).toBe(false)
    expect(fs.existsSync(`${target}.disabled`)).toBe(true)
    const disabled = await checkPack('https://cdn.test/manifest.json', vi.fn())
    expect(disabled.status).toBe('current')
    expect(disabled.entries[0].enabled).toBe(false)
    await setModEnabled('mods/test.jar', true)
    expect(fs.readFileSync(target).equals(content)).toBe(true)
  })
  it('keeps a mod disabled before its first download', async () => {
    await setModEnabled('mods/test.jar', false)
    const target = path.join(testRoot, 'minecraft', 'mods', 'test.jar')
    expect(fs.existsSync(`${target}.disabled`)).toBe(true)
    const report = await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(report.entries[0].enabled).toBe(false)
    expect(fs.existsSync(target)).toBe(false)
    await setModEnabled('mods/test.jar', true)
    await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(fs.readFileSync(target).equals(content)).toBe(true)
  })
  it('refuses a pack built for another Minecraft version or loader', async () => {
    await expect(syncPack('https://cdn.test/manifest.json', vi.fn(), { minecraftVersion: '1.20.1', loader: 'neoforge' })).rejects.toThrow(/Minecraft 1\.21\.1/)
    await expect(syncPack('https://cdn.test/manifest.json', vi.fn(), { minecraftVersion: '1.21.1', loader: 'fabric' })).rejects.toThrow(/NeoForge/)
  })
  it('downloads only configs when mod downloads are disabled', async () => {
    const config = Buffer.from('difficulty=hard\n')
    const configHash = crypto.createHash('sha256').update(config).digest('hex')
    const withConfig = {
      ...manifest,
      files: [
        ...manifest.files,
        { path: 'config/server.toml', url: 'https://cdn.test/config/server.toml', sha256: configHash, size: config.length },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const value = String(url)
      if (value.endsWith('manifest.json')) return new Response(JSON.stringify(withConfig), { status: 200 })
      if (value.endsWith('test.jar')) return new Response(content, { status: 200 })
      if (value.endsWith('server.toml')) return new Response(config, { status: 200 })
      return new Response('missing', { status: 404 })
    }))
    const noMods = { minecraftVersion: '1.21.1', loader: 'neoforge' as const, downloadMods: false }
    const check = await checkPack('https://cdn.test/manifest.json', vi.fn(), noMods)
    expect(check.changedFiles).toBe(1)
    expect(check.files.map((file) => file.path)).toEqual(['config/server.toml'])
    const result = await syncPack('https://cdn.test/manifest.json', vi.fn(), noMods)
    expect(result.status).toBe('synced')
    expect(fs.readFileSync(path.join(testRoot, 'minecraft', 'config', 'server.toml'), 'utf8')).toBe('difficulty=hard\n')
    expect(fs.existsSync(path.join(testRoot, 'minecraft', 'mods', 'test.jar'))).toBe(false)

    const withMods = { ...noMods, downloadMods: true }
    const enabledCheck = await checkPack('https://cdn.test/manifest.json', vi.fn(), withMods)
    expect(enabledCheck.changedFiles).toBe(1)
    expect(enabledCheck.files.map((file) => file.path)).toEqual(['mods/test.jar'])
    await syncPack('https://cdn.test/manifest.json', vi.fn(), withMods)
    expect(fs.readFileSync(path.join(testRoot, 'minecraft', 'mods', 'test.jar')).equals(content)).toBe(true)
  })
  it('does not remove launcher-managed mods while mod downloads are disabled', async () => {
    const data = path.join(testRoot, 'launcher-data')
    const mods = path.join(testRoot, 'minecraft', 'mods')
    const configDir = path.join(testRoot, 'minecraft', 'config')
    fs.mkdirSync(data, { recursive: true })
    fs.mkdirSync(mods, { recursive: true })
    fs.mkdirSync(configDir, { recursive: true })
    fs.writeFileSync(path.join(data, 'managed-files.json'), JSON.stringify({ files: { 'mods/old.jar': 'old-hash', 'config/old.toml': 'old-hash' } }))
    fs.writeFileSync(path.join(mods, 'old.jar'), 'old')
    fs.writeFileSync(path.join(configDir, 'old.toml'), 'old')
    const noMods = { minecraftVersion: '1.21.1', loader: 'neoforge' as const, downloadMods: false }
    const check = await checkPack('https://cdn.test/manifest.json', vi.fn(), noMods)
    expect(check.removedFiles).toBe(1)
    expect(check.files).toEqual([])
    const result = await syncPack('https://cdn.test/manifest.json', vi.fn(), noMods)
    expect(result.removedFiles).toBe(1)
    expect(fs.existsSync(path.join(mods, 'old.jar'))).toBe(true)
    expect(fs.existsSync(path.join(configDir, 'old.toml'))).toBe(false)
    expect(fs.existsSync(path.join(mods, 'test.jar'))).toBe(false)
  })
})
