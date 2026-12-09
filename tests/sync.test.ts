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
  it('removes only launcher-managed orphans and preserves player files', async () => {
    const data = path.join(testRoot, 'launcher-data')
    const mods = path.join(testRoot, 'minecraft', 'mods')
    fs.mkdirSync(data, { recursive: true })
    fs.mkdirSync(mods, { recursive: true })
    fs.writeFileSync(path.join(data, 'managed-files.json'), JSON.stringify({ files: { 'mods/old.jar': 'old-hash' } }))
    fs.writeFileSync(path.join(mods, 'old.jar'), 'old')
    fs.writeFileSync(path.join(mods, 'player-mod.jar'), 'keep')
    await syncPack('https://cdn.test/manifest.json', vi.fn())
    expect(fs.existsSync(path.join(mods, 'old.jar'))).toBe(false)
    expect(fs.readFileSync(path.join(mods, 'player-mod.jar'), 'utf8')).toBe('keep')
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
})
