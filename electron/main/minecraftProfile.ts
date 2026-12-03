import fs from 'node:fs'
import path from 'node:path'

export function ensureMinecraftLauncherProfile(root: string) {
  fs.mkdirSync(root, { recursive: true })
  const profile = path.join(root, 'launcher_profiles.json')
  if (fs.existsSync(profile)) return profile

  const initialProfile = JSON.stringify({ profiles: {} }, null, 2)
  try {
    fs.writeFileSync(profile, initialProfile, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  return profile
}
