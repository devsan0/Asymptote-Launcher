import { contextBridge, ipcRenderer } from 'electron'
import type { LauncherApi, LauncherSettings, LoaderKind } from '../src/types/launcher'

function subscribe<T>(channel: string, callback: (event: T) => void) {
  const listener = (_event: unknown, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: LauncherApi = {
  getSnapshot: () => ipcRenderer.invoke('launcher:snapshot'),
  saveSettings: (settings: LauncherSettings) => ipcRenderer.invoke('launcher:save-settings', settings),
  loginOffline: (name: string) => ipcRenderer.invoke('launcher:login-offline', name),
  logout: () => ipcRenderer.invoke('launcher:logout'),
  checkPack: () => ipcRenderer.invoke('launcher:check-pack'),
  syncPack: () => ipcRenderer.invoke('launcher:sync-pack'),
  launchGame: () => ipcRenderer.invoke('launcher:launch'),
  openInstallFolder: () => ipcRenderer.invoke('launcher:open-folder'),
  setModEnabled: (path: string, enabled: boolean) => ipcRenderer.invoke('launcher:set-mod-enabled', path, enabled),
  openExternal: (url: string) => ipcRenderer.invoke('launcher:open-external', url),
  installUpdate: () => ipcRenderer.invoke('launcher:install-update'),
  listMinecraftVersions: () => ipcRenderer.invoke('launcher:list-minecraft-versions'),
  listLoaderVersions: (loader: LoaderKind, minecraftVersion: string) => ipcRenderer.invoke('launcher:list-loader-versions', loader, minecraftVersion),
  onProgress: (callback) => subscribe('launcher:progress', callback),
  onLog: (callback) => subscribe('launcher:log', callback),
  onGameState: (callback) => subscribe('launcher:game-state', callback),
  onUpdateStatus: (callback) => subscribe('launcher:update-status', callback),
}

contextBridge.exposeInMainWorld('launcher', api)
