import { app, dialog } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { UpdateStatusEvent } from '../../src/types/launcher'

let started = false
let pending: UpdateInfo | null = null
let prompting = false
let isBusy: () => boolean = () => false
let availableVersion: string | undefined

async function promptPendingUpdate() {
  if (!pending || prompting || isBusy()) return
  prompting = true
  const info = pending
  try {
    const result = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Перезапустить', 'Позже'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: 'Обновление лаунчера',
      message: `Версия ${info.version} готова к установке.`,
      detail: 'Лаунчер перезапустится и продолжит работу уже на новой версии.',
    })
    if (result.response === 0) {
      pending = null
      autoUpdater.quitAndInstall()
    } else {
      // Do not ask again in this session; the update installs on exit.
      pending = null
    }
  } finally {
    prompting = false
  }
}

export function promptPendingUpdateIfAny() {
  void promptPendingUpdate()
}

export function setupAutoUpdater(busy: () => boolean, emitStatus: (event: UpdateStatusEvent) => void) {
  // Portable builds unpack into a temporary folder, so the NSIS updater
  // cannot replace them. Only installed builds update themselves.
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return
  if (started) return
  started = true
  isBusy = busy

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
    emitStatus({ state: 'downloaded', version: info.version, percent: 100 })
    pending = info
    void promptPendingUpdate()
  })

  // Give the launcher time to open before checking in the background.
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((error) => {
      console.warn('[updater]', error instanceof Error ? error.message : String(error))
    })
  }, 5000)
}
