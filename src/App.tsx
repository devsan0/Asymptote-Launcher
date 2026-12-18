import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Box, ChevronRight, CircleUserRound, CloudDownload, Cog, FolderOpen, Gamepad2, LogOut, Package, Play, RefreshCw, ScrollText, Settings, Terminal, UserRound, X } from 'lucide-react'
import Modal from './components/Modal'
import SettingsPage, { type SettingsSaveStatus, type SettingsSection } from './components/SettingsPage'
import type { VersionOption } from './components/VersionSelect'
import { LOADER_LABELS } from './lib/loaderLabels'
import { resolveHeroImage } from './lib/gallery'
import { buildThemeVars, findCustomTheme, isBuiltinTheme } from './lib/themeCatalog'
import { mockLauncher } from './lib/mockLauncher'
import type { Account, GameLogEvent, LauncherSettings, LauncherSnapshot, MinecraftVersionInfo, PackEntry, ProgressEvent, SyncReport } from './types/launcher'

const api = window.launcher || mockLauncher
type Page = 'play' | 'pack' | 'logs' | 'settings'
type Busy = 'check' | 'sync' | 'launch' | null

const SETTINGS_SAVE_DELAY = 400

const nav = [
  { id: 'play' as const, label: 'Играть', icon: Gamepad2 },
  { id: 'pack' as const, label: 'Сборка', icon: Package },
  { id: 'logs' as const, label: 'Журнал', icon: ScrollText },
  { id: 'settings' as const, label: 'Настройки', icon: Settings },
]

function bytes(value: number) {
  if (!value) return '0 МБ'
  return `${(value / 1024 / 1024).toFixed(value > 100_000_000 ? 0 : 1)} МБ`
}

function sameSettings(a: LauncherSettings, b: LauncherSettings) {
  return a.serverName === b.serverName
    && a.serverAddress === b.serverAddress
    && a.manifestUrl === b.manifestUrl
    && a.minecraftVersion === b.minecraftVersion
    && a.loader === b.loader
    && a.loaderVersion === b.loaderVersion
    && a.memoryGb === b.memoryGb
    && a.autoConnect === b.autoConnect
    && a.closeOnLaunch === b.closeOnLaunch
    && a.theme === b.theme
    && a.customThemes.length === b.customThemes.length
    && a.customThemes.every((theme, index) => {
      const other = b.customThemes[index]
      return theme === other || (theme.id === other.id
        && theme.name === other.name
        && theme.background === other.background
        && theme.accent === other.accent
        && theme.accentDeep === other.accentDeep
        && theme.text === other.text)
    })
    && a.showHeroArt === b.showHeroArt
    && a.uiAnimations === b.uiAnimations
    && a.heroImage === b.heroImage
    && a.heroShade === b.heroShade
    && a.heroTransparency === b.heroTransparency
    && a.customGallery.length === b.customGallery.length
    && a.customGallery.every((image, index) => {
      const other = b.customGallery[index]
      return image === other || (image.id === other.id && image.name === other.name && image.dataUrl === other.dataUrl)
    })
}

export default function App() {
  const [snapshot, setSnapshot] = useState<LauncherSnapshot | null>(null)
  const [page, setPage] = useState<Page>('play')
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null)
  const [saveStatus, setSaveStatus] = useState<SettingsSaveStatus>({ state: 'idle' })
  const [busy, setBusy] = useState<Busy>(null)
  const [modBusy, setModBusy] = useState<string | null>(null)
  const [report, setReport] = useState<SyncReport | null>(null)
  const [progress, setProgress] = useState<ProgressEvent | null>(null)
  const [logs, setLogs] = useState<GameLogEvent[]>([{ type: 'info', text: 'Лаунчер готов. Перед первым запуском проверьте сборку.', time: new Date().toISOString() }])
  const [accountOpen, setAccountOpen] = useState(false)
  const [nickname, setNickname] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState<LauncherSettings | null>(null)
  const [minecraftVersions, setMinecraftVersions] = useState<MinecraftVersionInfo[]>([])
  const [minecraftLoading, setMinecraftLoading] = useState(true)
  const [loaderVersions, setLoaderVersions] = useState<string[]>([])
  const [loaderLoading, setLoaderLoading] = useState(false)
  const lastSavedRef = useRef<LauncherSettings | null>(null)
  const saveSeq = useRef(0)

  useEffect(() => {
    void api.getSnapshot().then((value) => { lastSavedRef.current = value.settings; setSnapshot(value); setDraft(value.settings) }).catch((e) => setError(String(e.message || e)))
    const offProgress = api.onProgress(setProgress)
    const offLog = api.onLog((event) => setLogs((current) => [...current.slice(-399), event]))
    const offState = api.onGameState((running) => setSnapshot((current) => current ? { ...current, gameRunning: running } : current))
    return () => { offProgress(); offLog(); offState() }
  }, [])

  useEffect(() => {
    let cancelled = false
    setMinecraftLoading(true)
    void api.listMinecraftVersions()
      // The main process already returns stable releases from 1.12.2 on,
      // newest first.
      .then((list) => { if (!cancelled) setMinecraftVersions(list) })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!cancelled) setMinecraftLoading(false) })
    return () => { cancelled = true }
  }, [])

  const draftLoader = draft?.loader
  const draftMinecraft = draft?.minecraftVersion
  useEffect(() => {
    if (!draftLoader || !draftMinecraft || draftLoader === 'vanilla') {
      setLoaderVersions([])
      setLoaderLoading(false)
      return
    }
    let cancelled = false
    setLoaderLoading(true)
    void api.listLoaderVersions(draftLoader, draftMinecraft)
      .then((list) => {
        if (cancelled) return
        setLoaderVersions(list)
        setDraft((current) => {
          if (!current) return current
          if (!current.loaderVersion || list.includes(current.loaderVersion)) return current
          return { ...current, loaderVersion: '' }
        })
      })
      .catch((e) => {
        if (cancelled) return
        setLoaderVersions([])
        setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => { if (!cancelled) setLoaderLoading(false) })
    return () => { cancelled = true }
  }, [draftLoader, draftMinecraft])

  // Settings are saved automatically shortly after any change.
  useEffect(() => {
    if (!draft || !lastSavedRef.current) return
    const seq = ++saveSeq.current
    const serverName = draft.serverName.trim()
    const serverAddress = draft.serverAddress.trim()
    const manifestUrl = draft.manifestUrl.trim()
    if (!serverName) {
      setSaveStatus({ state: 'invalid', message: 'Укажите название сервера.' })
      return
    }
    if (!/^https:\/\//i.test(manifestUrl)) {
      setSaveStatus({ state: 'invalid', message: 'Ссылка на manifest.json должна использовать HTTPS.' })
      return
    }
    const next: LauncherSettings = { ...draft, serverName, serverAddress, manifestUrl }
    if (sameSettings(next, lastSavedRef.current)) {
      setSaveStatus((current) => current.state === 'idle' ? current : { state: 'idle' })
      return
    }
    setSaveStatus({ state: 'saving' })
    const timer = window.setTimeout(() => {
      if (seq !== saveSeq.current) return
      void api.saveSettings(next).then((saved) => {
        if (seq !== saveSeq.current) return
        lastSavedRef.current = saved.settings
        setSnapshot(saved)
        setSaveStatus({ state: 'idle' })
      }).catch((e) => {
        if (seq !== saveSeq.current) return
        setSaveStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) })
      })
    }, SETTINGS_SAVE_DELAY)
    return () => {
      window.clearTimeout(timer)
      if (saveSeq.current === seq) saveSeq.current += 1
    }
  }, [draft])

  const run = async (action: Exclude<Busy, null>, task: () => Promise<SyncReport | void>) => {
    setBusy(action); setError(''); setNotice('')
    try {
      const result = await task()
      if (result) {
        setReport(result)
        setNotice(result.status === 'updates' ? `Найдено обновлений: ${result.changedFiles + result.removedFiles}` : result.status === 'synced' ? 'Сборка обновлена и проверена' : 'Установлена актуальная сборка')
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(null) }
  }

  const play = async () => {
    if (!snapshot?.account) { setAccountOpen(true); return }
    await run('launch', () => api.launchGame())
  }

  const autoChecked = useRef(false)
  useEffect(() => {
    if (page !== 'pack' || autoChecked.current || report || busy) return
    const url = snapshot?.settings.manifestUrl || ''
    if (!url || url.includes('OWNER/REPO')) return
    autoChecked.current = true
    void run('check', api.checkPack)
  }, [page, report, busy, snapshot?.settings.manifestUrl])

  const login = async (event: FormEvent) => {
    event.preventDefault(); setError('')
    try {
      const account = await api.loginOffline(nickname)
      setSnapshot((current) => current ? { ...current, account } : current)
      setAccountOpen(false); setNotice(`Профиль ${account.name} выбран`)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  const logout = async () => {
    await api.logout(); setSnapshot((current) => current ? { ...current, account: null } : current); setNotice('Профиль удалён с этого устройства')
  }

  const changeDraft = (update: LauncherSettings | ((current: LauncherSettings) => LauncherSettings)) => {
    setDraft((current) => current ? (typeof update === 'function' ? update(current) : update) : current)
  }

  const toggleMod = async (entry: PackEntry, enabled: boolean) => {
    setModBusy(entry.path); setError(''); setNotice('')
    try {
      await api.setModEnabled(entry.path, enabled)
      setReport((current) => current ? {
        ...current,
        entries: current.entries.map((item) => item.path === entry.path ? { ...item, enabled } : item),
      } : current)
      setNotice(enabled ? `Мод «${entry.name}» включён` : `Мод «${entry.name}» выключен`)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setModBusy(null) }
  }

  const closeAccount = useCallback(() => setAccountOpen(false), [])
  const settings = snapshot?.settings
  const account: Account | null = snapshot?.account || null

  if (!snapshot || !settings || !draft) return <main className="loading-screen"><Cog className="spin" size={38} /><p>Загружаем лаунчер…</p></main>

  const minecraftOptions: VersionOption[] = minecraftVersions.map((version, index) => ({
    value: version.id,
    label: version.id,
    hint: index === 0 ? 'последний релиз' : undefined,
  }))
  const loaderVersionOptions: VersionOption[] = draft.loader === 'vanilla' ? [] : [
    { value: '', label: 'Последняя стабильная (авто)', hint: loaderVersions[0] ? `Сейчас: ${loaderVersions[0]}` : undefined },
    ...loaderVersions.map((version, index) => ({ value: version, label: version, hint: index === 0 ? 'последняя' : undefined })),
  ]
  const activeCustomTheme = findCustomTheme(settings.theme, settings.customThemes)
  const themeStyle = activeCustomTheme ? buildThemeVars(activeCustomTheme) as unknown as CSSProperties : undefined
  return <div className={settings.uiAnimations ? 'launcher-shell' : 'launcher-shell no-motion'} data-theme={isBuiltinTheme(settings.theme) ? settings.theme : undefined} style={themeStyle}>
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('play')} aria-label="На главную">
        <span className="brand-mark"><Cog size={29} strokeWidth={1.6} /></span>
        <span><strong>ASYMPTOTE</strong><small>LAUNCHER · {snapshot.appVersion}</small></span>
      </button>
      <nav aria-label="Основная навигация">
        {nav.map((item, index) => <button key={item.id} className={page === item.id ? 'nav-item active' : 'nav-item'} onClick={() => { setPage(item.id); if (item.id === 'settings') setSettingsSection(null) }}>
          <span className="nav-number">0{index + 1}</span><item.icon size={20} strokeWidth={1.7} /><span>{item.label}</span>{page === item.id && <ChevronRight size={16} className="nav-arrow" />}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <p>Asymptote Launcher<br /><span>{snapshot?.appVersion || '—'}</span></p>
      </div>
    </aside>

    <main className="main-content">
      <header className="topbar">
        <div>{page !== 'play' && <><span className="topbar-label">СЕРВЕР</span><strong>{settings.serverName}</strong>{settings.serverAddress && <span className="server-address">{settings.serverAddress}</span>}</>}</div>
        <button className="profile-button" onClick={() => setAccountOpen(true)}>
          <span className="avatar"><UserRound size={19} /></span>
          <span><strong>{account?.name || 'Войти в аккаунт'}</strong></span>
          <ChevronRight size={16} />
        </button>
      </header>

      <div className="page-scroll">
        {page === 'play' && <section className="play-page">
          <div className={settings.showHeroArt ? 'hero' : 'hero hero-plain'}>
            {settings.showHeroArt && <div className="hero-bg" style={{ backgroundImage: `url("${resolveHeroImage(settings)}")`, opacity: 1 - settings.heroTransparency / 100 }} />}
            <div className="hero-shade" />
            <div className="hero-dim" style={{ opacity: settings.heroShade / 100 }} />
            <div className="hero-mechanics" aria-hidden="true"><Cog size={82} strokeWidth={0.8} /><Cog size={42} strokeWidth={0.9} /></div>
            <div className="hero-actions">
              <button className="play-button" onClick={play} disabled={busy !== null || snapshot.gameRunning}>
                {busy === 'launch' ? <RefreshCw className="spin" size={22} /> : <Play size={22} fill="currentColor" />}
                <span>{snapshot.gameRunning ? 'В ИГРЕ' : busy === 'launch' ? 'ПОДГОТОВКА' : 'ИГРАТЬ'}</span>
              </button>
              <button className="secondary-button" onClick={() => void run('check', api.checkPack)} disabled={busy !== null}><RefreshCw size={17} className={busy === 'check' ? 'spin' : ''} />Проверить обновления</button>
            </div>
            <div className="hero-meta">
              <span>MINECRAFT<strong>{settings.minecraftVersion}</strong></span>
              <span>ЯДРО<strong>{LOADER_LABELS[settings.loader]}{settings.loaderVersion ? ` ${settings.loaderVersion}` : ''}</strong></span>
            </div>
          </div>
        </section>}

        {page === 'pack' && <section className="content-page">
          <div className="section-heading"><div><span className="eyebrow">ЦЕЛОСТНОСТЬ СБОРКИ</span><h1>Моды и файлы</h1></div><div className="pack-actions"><button className="secondary-button" onClick={() => { setError(''); void api.openInstallFolder().catch((e) => setError(e instanceof Error ? e.message : String(e))) }}><FolderOpen size={18} />Открыть проводник</button><button className="primary-small" onClick={() => void run(report?.status === 'updates' ? 'sync' : 'check', report?.status === 'updates' ? api.syncPack : api.checkPack)} disabled={busy !== null}>{report?.status === 'updates' ? <CloudDownload size={18} /> : <RefreshCw size={18} />}{report?.status === 'updates' ? 'Обновить сейчас' : 'Проверить GitHub'}</button></div></div>
          <div className="pack-summary">
            <div><small>ВЕРСИЯ СБОРКИ</small><strong>{report?.packVersion || '—'}</strong></div><div><small>ВСЕГО ФАЙЛОВ</small><strong>{report?.totalFiles || '—'}</strong></div><div><small>ОБЩИЙ РАЗМЕР</small><strong>{report ? bytes(report.totalBytes) : '—'}</strong></div><div><small>ИЗМЕНЕНО</small><strong className={report?.changedFiles ? 'accent-text' : ''}>{report?.changedFiles ?? '—'}</strong></div>
          </div>
          <div className="file-table">
            <div className="file-row file-head"><span>ФАЙЛ</span><span>РАЗМЕР</span><span>СТАТУС</span></div>
            {report?.files.map((file) => <div className="file-row" key={file.path}><span><Box size={18} /><span><strong>{file.path.split('/').pop()}</strong><small>{file.path}</small></span></span><span>{bytes(file.size)}</span><span className="file-status"><CloudDownload size={15} />Будет скачан</span></div>)}
          </div>
          {report && report.entries.length > 0 && <section className="mods-section">
            <div className="mods-heading"><h2>Моды</h2><span>{report.entries.filter((entry) => entry.enabled).length} из {report.entries.length} включено</span></div>
            <div className="mod-list">
              {report.entries.map((entry) => <div className="mod-row" key={entry.path}>
                <span><Package size={17} /><span><strong>{entry.name}</strong><small>{entry.path}</small></span></span>
                <span>{bytes(entry.size)}</span>
                <label className="mod-toggle"><span>{entry.enabled ? 'Включён' : 'Выключен'}</span><input type="checkbox" checked={entry.enabled} disabled={modBusy !== null} aria-label={`${entry.name}: ${entry.enabled ? 'включён' : 'выключен'}`} onChange={(e) => void toggleMod(entry, e.target.checked)} /></label>
              </div>)}
            </div>
          </section>}
        </section>}

        {page === 'logs' && <section className="content-page">
          <div className="section-heading"><div><span className="eyebrow">ДИАГНОСТИКА</span><h1>Журнал запуска</h1><p>События синхронизации, установки ядра и игрового процесса.</p></div><button className="secondary-button" onClick={() => setLogs([])}><X size={17} />Очистить</button></div>
          <div className="terminal" aria-live="polite"><div className="terminal-head"><Terminal size={16} /><span>launcher.log</span><span>{logs.length} строк</span></div>{logs.length ? logs.map((log, index) => <div className={`log-line ${log.type}`} key={index}><time>{new Date(log.time).toLocaleTimeString('ru-RU')}</time><span>{log.type.toUpperCase()}</span><pre>{log.text}</pre></div>) : <div className="empty-state"><ScrollText size={30} /><p>Журнал пуст.</p></div>}</div>
        </section>}

        {page === 'settings' && <SettingsPage
          section={settingsSection}
          onSectionChange={setSettingsSection}
          draft={draft}
          onChange={changeDraft}
          maxMemoryGb={snapshot.maxMemoryGb}
          saveStatus={saveStatus}
          minecraftOptions={minecraftOptions}
          loaderVersionOptions={loaderVersionOptions}
          minecraftLoading={minecraftLoading}
          loaderLoading={loaderLoading}
        />}
      </div>

      {progress && busy && <div className="progress-dock"><div><span>{progress.message}</span><strong>{progress.percent}%</strong></div><div className="progress-track"><i style={{ width: `${Math.min(100, progress.percent)}%` }} /></div>{progress.fileName && <small>{progress.fileName}</small>}</div>}
    </main>

    {accountOpen && <Modal title="Профиль игрока" onClose={closeAccount}>
      {account ? <div className="current-account"><span className="large-avatar"><CircleUserRound size={40} /></span><div><h3>{account.name}</h3></div><button className="danger-button" onClick={() => void logout().then(closeAccount)} aria-label="Выйти"><LogOut size={17} /></button></div> : <form className="auth-form" onSubmit={login}><div className="auth-icon"><UserRound size={28} /></div><h3>Играть по никнейму</h3><p>Введите никнейм, под которым будете играть.</p><label>Никнейм<input value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="Steve" pattern="[A-Za-z0-9_]{3,16}" required maxLength={16} /></label><button className="primary-small wide" type="submit">Создать профиль<ChevronRight size={18} /></button></form>}
    </Modal>}

    {(error || notice) && <div className={error ? 'toast error' : 'toast'} role="status"><span>{error || notice}</span><button onClick={() => { setError(''); setNotice('') }} aria-label="Закрыть уведомление"><X size={17} /></button></div>}
  </div>
}
