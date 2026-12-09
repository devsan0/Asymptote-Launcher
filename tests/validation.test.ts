import { describe, expect, it } from 'vitest'
import { parseManifest, validateManagedPath } from '../electron/main/validation'

const base = {
  schemaVersion: 1,
  packName: 'Test', packVersion: '1.0.0', minecraftVersion: '1.21.1', neoForgeVersion: '21.1.216',
}

describe('manifest security', () => {
  it.each(['mods/example.jar', 'config/server.toml', 'defaultconfigs/options.txt'])('accepts %s', (value) => expect(validateManagedPath(value)).toBe(value))
  it.each(['../evil.jar', '/mods/evil.jar', 'mods/../../evil', 'C:/evil.jar', 'saves/world.dat', 'mods\\evil.jar', 'mods//evil.jar'])('rejects %s', (value) => expect(() => validateManagedPath(value)).toThrow())
  it('rejects a duplicate path', () => {
    const file = { path: 'mods/a.jar', url: 'https://example.com/a.jar', sha256: 'a'.repeat(64), size: 1 }
    expect(() => parseManifest({ ...base, files: [file, file] })).toThrow(/повторяется/)
  })
  it('rejects non-HTTPS downloads and invalid hashes', () => {
    const file = { path: 'mods/a.jar', url: 'http://example.com/a.jar', sha256: 'bad', size: 1 }
    expect(() => parseManifest({ ...base, files: [file] })).toThrow()
  })
  it('accepts another Minecraft release version', () => expect(parseManifest({ ...base, minecraftVersion: '1.20.1', files: [] }).minecraftVersion).toBe('1.20.1'))
  it('rejects a malformed Minecraft version', () => expect(() => parseManifest({ ...base, minecraftVersion: '../evil', files: [] })).toThrow())
})
