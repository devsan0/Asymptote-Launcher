import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { LauncherSettings, ProgressEvent, GameLogEvent } from '../../src/types/launcher'
import { getSettings, saveSettings, getAccount, saveOfflineAccount, clearAccount, installDir, isPackConfigured } from './store'
import { checkPack, syncPack, setModEnabled } from './sync'
import { isGameRunning, launchGame } from './game'
import { memoryLimits } from './memory'
import { promptPendingUpdateIfAny, setupAutoUpdater } from './updater'

declare global {
  var broadcastProgress: ((event: ProgressEvent) => void) | undefined
  var broadcastLog: ((event: GameLogEvent) => void) | undefined
  var broadcastGameState: ((running: boolean) => void) | undefined
}

let mainWindow: BrowserWindow | null = null
const send = (channel: string, payload: unknown) => mainWindow?.webContents.send(channel, payload)
globalThis.broadcastProgress = (event) => send('launcher:progress', event)
globalThis.broadcastLog = (event) => send('launcher:log', event)
globalThis.broadcastGameState = (running) => send('launcher:game-state', running)

function snapshot() {
  const settings = getSettings()
  return { settings, account: getAccount(), appVersion: app.getVersion(), gameRunning: isGameRunning(), installDir: installDir(), ...memoryLimits() }
}

function packUrl() {
  const url = getSettings().manifestUrl
  if (!isPackConfigured(url)) throw new Error('Сборка не настроена: укажите ссылку на manifest.json в настройках.')
  return url
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 780,
    minWidth: 980,
    minHeight: 650,
    show: false,
    backgroundColor: '#0A3323',
    title: 'Asymptote Launcher',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => { mainWindow = null })
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) await mainWindow.loadURL(devUrl)
  else await mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'))
}

app.whenReady().then(async () => {
  ipcMain.handle('launcher:snapshot', async () => snapshot())
  ipcMain.handle('launcher:save-settings', async (_event, settings: LauncherSettings) => {
    const saved = saveSettings(settings)
    return { ...snapshot(), settings: saved }
  })
  ipcMain.handle('launcher:login-offline', (_event, name: string) => saveOfflineAccount(name))
  ipcMain.handle('launcher:logout', () => clearAccount())
  ipcMain.handle('launcher:check-pack', () => checkPack(packUrl(), (event) => globalThis.broadcastProgress?.({ ...event, percent: event.total ? Math.round(event.current / event.total * 100) : 0 })))
  ipcMain.handle('launcher:sync-pack', () => syncPack(packUrl(), (event) => globalThis.broadcastProgress?.({ ...event, percent: event.total ? Math.round(event.current / event.total * 100) : 0 })))
  ipcMain.handle('launcher:set-mod-enabled', (_event, filePath: string, enabled: boolean) => setModEnabled(filePath, enabled))
  ipcMain.handle('launcher:launch', async () => {
    const settings = getSettings()
    if (isPackConfigured(settings.manifestUrl)) {
      await syncPack(settings.manifestUrl, (event) => globalThis.broadcastProgress?.({ ...event, percent: event.total ? Math.round(event.current / event.total * 100) : 0 }))
    }
    await launchGame(settings)
    if (settings.closeOnLaunch) mainWindow?.hide()
    promptPendingUpdateIfAny()
  })
  ipcMain.handle('launcher:open-folder', async () => {
    const modsDir = path.join(installDir(), 'mods')
    fs.mkdirSync(modsDir, { recursive: true })
    const error = await shell.openPath(modsDir)
    if (error) throw new Error(error)
  })
  ipcMain.handle('launcher:open-external', (_event, url: string) => {
    if (!/^https:\/\//i.test(url)) throw new Error('Разрешены только HTTPS-ссылки.')
    return shell.openExternal(url)
  })
  await createWindow()
  setupAutoUpdater(() => isGameRunning())
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow() })
}).catch((error) => {
  dialog.showErrorBox('Ошибка запуска', error instanceof Error ? error.message : String(error))
  app.quit()
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
