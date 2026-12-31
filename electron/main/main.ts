import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { LauncherSettings, ProgressEvent, GameLogEvent, LoaderKind, UpdateStatusEvent } from '../../src/types/launcher'
import { getSettings, saveSettings, getAccount, saveOfflineAccount, clearAccount, gameDir, isPackConfigured } from './store'
import { checkPack, syncPack, setModEnabled, PackCompatibilityError, type PackTarget } from './sync'
import { isGameRunning, launchGame } from './game'
import { memoryLimits } from './memory'
import { installPendingUpdate, setupAutoUpdater } from './updater'
import { listLoaderVersions, listMinecraftVersions } from './versions'

declare global {
  var broadcastProgress: ((event: ProgressEvent) => void) | undefined
  var broadcastLog: ((event: GameLogEvent) => void) | undefined
  var broadcastGameState: ((running: boolean) => void) | undefined
  var broadcastUpdateStatus: ((event: UpdateStatusEvent) => void) | undefined
}

let mainWindow: BrowserWindow | null = null
const send = (channel: string, payload: unknown) => mainWindow?.webContents.send(channel, payload)
globalThis.broadcastProgress = (event) => send('launcher:progress', event)
globalThis.broadcastLog = (event) => send('launcher:log', event)
globalThis.broadcastGameState = (running) => send('launcher:game-state', running)
globalThis.broadcastUpdateStatus = (event) => send('launcher:update-status', event)

function snapshot() {
  const settings = getSettings()
  return { settings, account: getAccount(), appVersion: app.getVersion(), gameRunning: isGameRunning(), installDir: gameDir(settings), ...memoryLimits() }
}

function packUrl() {
  const url = getSettings().manifestUrl
  if (!isPackConfigured(url)) throw new Error('Сборка не настроена: укажите ссылку на manifest.json в настройках.')
  return url
}

function packTarget(settings: LauncherSettings): PackTarget {
  return { minecraftVersion: settings.minecraftVersion, loader: settings.loader, downloadMods: settings.downloadMods !== false }
}

function emitProgress(event: Omit<ProgressEvent, 'percent'> & { percent?: number }) {
  globalThis.broadcastProgress?.({ ...event, percent: event.total ? Math.round(event.current / event.total * 100) : 0 })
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
  ipcMain.handle('launcher:check-pack', () => {
    const settings = getSettings()
    return checkPack(packUrl(), emitProgress, packTarget(settings))
  })
  ipcMain.handle('launcher:sync-pack', () => {
    const settings = getSettings()
    return syncPack(packUrl(), emitProgress, packTarget(settings))
  })
  ipcMain.handle('launcher:set-mod-enabled', (_event, filePath: string, enabled: boolean) => setModEnabled(filePath, enabled))
  ipcMain.handle('launcher:list-minecraft-versions', () => listMinecraftVersions())
  ipcMain.handle('launcher:list-loader-versions', (_event, loader: LoaderKind, minecraftVersion: string) => listLoaderVersions(loader, minecraftVersion))
  ipcMain.handle('launcher:launch', async () => {
    const settings = getSettings()
    if (isPackConfigured(settings.manifestUrl)) {
      try {
        await syncPack(settings.manifestUrl, emitProgress, packTarget(settings))
      } catch (error) {
        // The server pack belongs to one Minecraft version and loader. When
        // another build is selected, launch it without the server mods.
        if (!(error instanceof PackCompatibilityError)) throw error
        globalThis.broadcastLog?.({ type: 'info', text: `Сборка сервера пропущена: ${error.message}`, time: new Date().toISOString() })
      }
    }
    await launchGame(settings)
    if (settings.closeOnLaunch) mainWindow?.hide()
  })
  ipcMain.handle('launcher:open-folder', async () => {
    const modsDir = path.join(gameDir(), 'mods')
    fs.mkdirSync(modsDir, { recursive: true })
    const error = await shell.openPath(modsDir)
    if (error) throw new Error(error)
  })
  ipcMain.handle('launcher:open-external', (_event, url: string) => {
    if (!/^https:\/\//i.test(url)) throw new Error('Разрешены только HTTPS-ссылки.')
    return shell.openExternal(url)
  })
  ipcMain.handle('launcher:install-update', () => installPendingUpdate())
  await createWindow()
  setupAutoUpdater((event) => globalThis.broadcastUpdateStatus?.(event))
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow() })
}).catch((error) => {
  dialog.showErrorBox('Ошибка запуска', error instanceof Error ? error.message : String(error))
  app.quit()
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
