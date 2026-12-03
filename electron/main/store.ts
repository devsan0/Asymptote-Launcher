import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { Account, LauncherSettings } from '../../src/types/launcher'
import { clampMemory } from './memory'

const defaultSettings: LauncherSettings = {
  serverName: 'Asymptote',
  serverAddress: '',
  manifestUrl: 'https://raw.githubusercontent.com/devsan0/List-modpack-MCLauncher-1.21.1/main/manifest.json',
  minecraftVersion: '1.21.1',
  neoForgeVersion: '21.1.268',
  memoryGb: 8,
  autoConnect: false,
  closeOnLaunch: false,
}

export function isPackConfigured(url: string) {
  const value = String(url || '').trim()
  return /^https:\/\//i.test(value) && !/OWNER\/REPO/i.test(value)
}

export function dataDir() {
  const dir = path.join(app.getPath('userData'), 'launcher-data')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function installDir() {
  const dir = path.join(app.getPath('userData'), 'minecraft')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function readJson<T>(file: string, fallback: T): T {
  try {
    // Some editors write UTF-8 with a BOM; JSON.parse rejects it.
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    return { ...fallback, ...JSON.parse(raw) }
  } catch {
    return fallback
  }
}

export function getSettings(): LauncherSettings {
  const value = readJson<LauncherSettings>(path.join(dataDir(), 'settings.json'), defaultSettings)
  const savedManifest = String(value.manifestUrl || '').trim()
  return {
    serverName: value.serverName || defaultSettings.serverName,
    serverAddress: value.serverAddress || '',
    // Older builds shipped an OWNER/REPO placeholder. Replace it with the
    // real public pack so a fresh install works without opening settings.
    manifestUrl: !savedManifest || /OWNER\/REPO/i.test(savedManifest) ? defaultSettings.manifestUrl : savedManifest,
    minecraftVersion: '1.21.1',
    neoForgeVersion: value.neoForgeVersion || defaultSettings.neoForgeVersion,
    memoryGb: clampMemory(value.memoryGb),
    autoConnect: value.autoConnect === true,
    closeOnLaunch: value.closeOnLaunch === true,
  }
}

export function saveSettings(input: LauncherSettings): LauncherSettings {
  const current = getSettings()
  const next: LauncherSettings = {
    ...current,
    ...input,
    minecraftVersion: '1.21.1',
    serverName: String(input.serverName).trim().slice(0, 60) || 'Asymptote',
    serverAddress: String(input.serverAddress).trim().slice(0, 255),
    manifestUrl: String(input.manifestUrl).trim(),
    neoForgeVersion: String(input.neoForgeVersion).trim(),
    memoryGb: clampMemory(input.memoryGb),
  }
  if (!next.manifestUrl.startsWith('https://')) throw new Error('Ссылка на manifest.json должна использовать HTTPS.')
  if (!/^\d+\.\d+\.\d+$/.test(next.neoForgeVersion)) throw new Error('Укажите NeoForge в формате 21.1.xxx.')
  fs.writeFileSync(path.join(dataDir(), 'settings.json'), JSON.stringify(next, null, 2), { mode: 0o600 })
  return next
}

export function getAccount(): Account | null {
  try {
    const account = JSON.parse(fs.readFileSync(path.join(dataDir(), 'account.json'), 'utf8')) as Account
    return account.kind === 'offline' && account.name && account.uuid
      ? { kind: 'offline', name: account.name, uuid: account.uuid }
      : null
  } catch {
    return null
  }
}

export function saveOfflineAccount(name: string): Account {
  const clean = name.trim()
  if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) throw new Error('Ник: 3–16 символов, только латиница, цифры и _.')
  const account = { kind: 'offline' as const, name: clean, uuid: crypto.randomUUID() }
  fs.writeFileSync(path.join(dataDir(), 'account.json'), JSON.stringify(account, null, 2), { mode: 0o600 })
  return account
}

export function clearAccount() {
  fs.rmSync(path.join(dataDir(), 'account.json'), { force: true })
}
