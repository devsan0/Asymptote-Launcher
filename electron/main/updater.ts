import { app } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { UpdateStatusEvent } from '../../src/types/launcher'

let started = false
let pending: UpdateInfo | null = null
let availableVersion: string | undefined

/** Starts the already downloaded update silently, without the installer wizard. */
export function installPendingUpdate(): boolean {
  if (!pending) return false
  pending = null
  autoUpdater.quitAndInstall(true, true)
  return true
}

export function setupAutoUpdater(emitStatus: (event: UpdateStatusEvent) => void) {
  // Portable builds unpack into a temporary folder, so the NSIS updater
  // cannot replace them. Only installed builds update themselves.
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return
  if (started) return
  started = true

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('error', (error) => {
    console.warn('[updater]', error instanceof Error ? error.message : String(error))
  })

  autoUpdater.on('update-available', (info) => {
    availableVersion = info.version
    emitStatus({ state: 'downloading', version: info.version, percent: 0 })
  })

  autoUpdater.on('download-progress', (progress) => {
    emitStatus({ state: 'downloading', version: availableVersion, percent: Math.max(0, Math.min(100, Math.round(progress.percent))) })
  })

  autoUpdater.on('update-downloaded', (info) => {
    availableVersion = info.version
    pending = info
    emitStatus({ state: 'downloaded', version: info.version, percent: 100 })
  })

  // Give the launcher time to open before checking in the background.
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((error) => {
      console.warn('[updater]', error instanceof Error ? error.message : String(error))
    })
  }, 5000)
}
