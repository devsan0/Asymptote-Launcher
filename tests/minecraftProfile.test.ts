import { describe, expect, it, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ensureMinecraftLauncherProfile } from '../electron/main/minecraftProfile'

const roots: string[] = []
function testRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `asymptote-profile-${process.pid}-`))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('Minecraft launcher profile', () => {
  it('creates the profile required by the NeoForge installer', () => {
    const root = path.join(testRoot(), 'minecraft')
    const profile = ensureMinecraftLauncherProfile(root)

    expect(path.basename(profile)).toBe('launcher_profiles.json')
    expect(JSON.parse(fs.readFileSync(profile, 'utf8'))).toEqual({ profiles: {} })
  })

  it('preserves existing launcher profiles', () => {
    const root = testRoot()
    const profile = path.join(root, 'launcher_profiles.json')
    const existing = { profiles: { player: { name: 'Player' } } }
    fs.writeFileSync(profile, JSON.stringify(existing))

    ensureMinecraftLauncherProfile(root)
    expect(JSON.parse(fs.readFileSync(profile, 'utf8'))).toEqual(existing)
  })
})
