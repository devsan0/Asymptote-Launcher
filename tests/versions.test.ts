import { describe, expect, it, vi } from 'vitest'
import { listLoaderVersions, listMinecraftVersions, neoForgePrefix } from '../electron/main/versions'

const neoForgeXml = `<metadata><versioning><versions>
  <version>21.1.3</version>
  <version>21.1.10</version>
  <version>21.1.2</version>
  <version>21.1.0-beta</version>
  <version>20.4.1</version>
</versions></versioning></metadata>`

const forgeXml = `<metadata><versioning><versions>
  <version>1.21.1-52.0.1</version>
  <version>1.21.1-52.0.10</version>
  <version>1.21.1-52.0.2</version>
  <version>1.20.1-47.2.0</version>
</versions></versioning></metadata>`

describe('version catalogs', () => {
  it('builds NeoForge prefixes from Minecraft versions', () => {
    expect(neoForgePrefix('1.21.1')).toBe('21.1')
    expect(neoForgePrefix('1.21')).toBe('21.0')
    expect(neoForgePrefix('1.20.4')).toBe('20.4')
    expect(neoForgePrefix('26.4')).toBe('26.4')
  })

  it('sorts NeoForge, Forge and Fabric versions newest first', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const value = String(url)
      if (value.includes('neoforged')) return new Response(neoForgeXml, { status: 200 })
      if (value.includes('minecraftforge')) return new Response(forgeXml, { status: 200 })
      if (value.includes('meta.fabricmc.net')) return new Response(JSON.stringify([
        { loader: { version: '0.16.9', stable: true } },
        { loader: { version: '0.17.0-beta', stable: false } },
        { loader: { version: '0.16.8', stable: true } },
      ]), { status: 200 })
      return new Response('{}', { status: 200 })
    }))
    await expect(listLoaderVersions('neoforge', '1.21.1')).resolves.toEqual(['21.1.10', '21.1.3', '21.1.2'])
    await expect(listLoaderVersions('forge', '1.21.1')).resolves.toEqual(['52.0.10', '52.0.2', '52.0.1'])
    await expect(listLoaderVersions('fabric', '1.21.1')).resolves.toEqual(['0.16.9', '0.16.8', '0.17.0-beta'])
    await expect(listLoaderVersions('vanilla', '1.21.1')).resolves.toEqual([])
  })

  it('reads only stable Mojang releases from 1.12.2 on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      versions: [
        { id: '26.4', type: 'release', releaseTime: '2026-12-08T09:55:40+00:00' },
        { id: '26.4-rc-2', type: 'snapshot', releaseTime: '2026-12-01T00:00:00+00:00' },
        { id: '1.21.1', type: 'release', releaseTime: '2024-08-08T00:00:00+00:00' },
        { id: '1.12.2', type: 'release', releaseTime: '2017-09-18T00:00:00+00:00' },
        { id: '1.11.2', type: 'release', releaseTime: '2016-12-21T00:00:00+00:00' },
        { id: 'b1.7.3', type: 'old_beta', releaseTime: '2011-07-08T00:00:00+00:00' },
      ],
    }), { status: 200 })))
    const versions = await listMinecraftVersions()
    expect(versions.map((version) => version.id)).toEqual(['26.4', '1.21.1', '1.12.2'])
  })
})
