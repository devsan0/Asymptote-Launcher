import { useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowLeft, ArrowRight, Box, Check, ImagePlus, Palette, RefreshCw, Rocket, Server, Trash2, type LucideIcon } from 'lucide-react'
import VersionSelect, { type VersionOption } from './VersionSelect'
import { LOADER_LABELS } from '../lib/loaderLabels'
import { galleryImages, heroImageName, prepareGalleryImage } from '../lib/gallery'
import { createCustomImageId, DEFAULT_HERO_IMAGE, MAX_CUSTOM_GALLERY } from '../lib/galleryCatalog'
import type { CustomGalleryImage, LauncherSettings, LauncherTheme, LoaderKind } from '../types/launcher'

export type SettingsSection = 'server' | 'game' | 'launch' | 'customize'

export interface SettingsSaveStatus {
  state: 'idle' | 'saving' | 'invalid' | 'error'
  message?: string
}

interface Props {
  section: SettingsSection | null
  onSectionChange: (section: SettingsSection | null) => void
  draft: LauncherSettings
  onChange: (update: LauncherSettings | ((current: LauncherSettings) => LauncherSettings)) => void
  maxMemoryGb: number
  saveStatus: SettingsSaveStatus
  minecraftOptions: VersionOption[]
  loaderVersionOptions: VersionOption[]
  minecraftLoading: boolean
  loaderLoading: boolean
}

const SECTIONS: { id: SettingsSection; title: string; icon: LucideIcon }[] = [
  { id: 'server', title: 'Сервер', icon: Server },
  { id: 'game', title: 'Версия игры', icon: Box },
  { id: 'launch', title: 'Запуск игры', icon: Rocket },
  { id: 'customize', title: 'Кастомизация лаунчера', icon: Palette },
]

const loaderOptions: VersionOption[] = [
  { value: 'neoforge', label: 'NeoForge', hint: 'Загрузчик для современных сборок' },
  { value: 'forge', label: 'Forge', hint: 'Классический загрузчик модов' },
  { value: 'fabric', label: 'Fabric', hint: 'Лёгкий загрузчик модов' },
  { value: 'vanilla', label: 'Vanilla', hint: 'Чистый Minecraft без модов' },
]

const THEMES: { id: LauncherTheme; label: string; colors: [string, string, string, string] }[] = [
  { id: 'brass', label: 'Бронза', colors: ['#0A3323', '#EFBB55', '#79380B', '#FEE39F'] },
  { id: 'emerald', label: 'Изумруд', colors: ['#06231B', '#4FD88A', '#145C3A', '#D8FFE5'] },
  { id: 'sapphire', label: 'Лазурит', colors: ['#0A2238', '#64B5F6', '#1B4F86', '#DCEFFF'] },
  { id: 'crimson', label: 'Багрец', colors: ['#2A1318', '#F08A6A', '#8C2F2A', '#FFE0D6'] },
]

const THEME_LABELS: Record<LauncherTheme, string> = {
  brass: 'Бронза',
  emerald: 'Изумруд',
  sapphire: 'Лазурит',
  crimson: 'Багрец',
}

function hostOf(url: string) {
  try {
    return new URL(url).host
  } catch {
    return 'manifest.json'
  }
}

function sectionSummary(id: SettingsSection, draft: LauncherSettings): string[] {
  switch (id) {
    case 'server':
      return [draft.serverName.trim() || 'Asymptote', draft.serverAddress.trim() || hostOf(draft.manifestUrl)]
    case 'game':
      return [
        `Minecraft ${draft.minecraftVersion}`,
        `${LOADER_LABELS[draft.loader]}${draft.loaderVersion ? ` ${draft.loaderVersion}` : draft.loader === 'vanilla' ? '' : ' · авто'}`,
      ]
    case 'launch':
      return [`${draft.memoryGb} ГБ оперативной памяти`, draft.autoConnect ? 'Автовход на сервер' : 'Автовход выключен']
    case 'customize':
      return [
        `Тема · ${THEME_LABELS[draft.theme]}`,
        `Фон · ${draft.showHeroArt ? heroImageName(draft) : 'выключен'}`,
        `Анимации ${draft.uiAnimations ? 'вкл' : 'выкл'}`,
      ]
  }
}

export default function SettingsPage({
  section,
  onSectionChange,
  draft,
  onChange,
  maxMemoryGb,
  saveStatus,
  minecraftOptions,
  loaderVersionOptions,
  minecraftLoading,
  loaderLoading,
}: Props) {
  const [galleryError, setGalleryError] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const images = useMemo(() => galleryImages(draft.customGallery), [draft.customGallery])

  const loaderLabel = LOADER_LABELS[draft.loader]
  const current = section ? SECTIONS.find((item) => item.id === section) || null : null
  const currentIndex = section ? SECTIONS.findIndex((item) => item.id === section) : -1

  const pickHeroImage = (id: string) => {
    onChange((currentDraft) => ({ ...currentDraft, heroImage: id, showHeroArt: true }))
  }

  const removeCustomImage = (id: string) => {
    onChange((currentDraft) => ({
      ...currentDraft,
      customGallery: currentDraft.customGallery.filter((image) => image.id !== id),
      heroImage: currentDraft.heroImage === id ? DEFAULT_HERO_IMAGE : currentDraft.heroImage,
    }))
  }

  const addImages = async (fileList: FileList | null) => {
    const files = fileList ? Array.from(fileList) : []
    if (!files.length) return
    setGalleryError('')
    const room = MAX_CUSTOM_GALLERY - draft.customGallery.length
    if (room <= 0) {
      setGalleryError(`Достигнут лимит: не больше ${MAX_CUSTOM_GALLERY} своих картинок.`)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    const accepted = files.slice(0, room)
    setUploading(true)
    const added: CustomGalleryImage[] = []
    const failed: string[] = []
    try {
      for (const file of accepted) {
        try {
          const dataUrl = await prepareGalleryImage(file)
          const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 40) || 'Своя картинка'
          added.push({ id: createCustomImageId(), name, dataUrl })
        } catch {
          failed.push(file.name)
        }
      }
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
    if (added.length) {
      const firstId = added[0].id
      onChange((currentDraft) => ({
        ...currentDraft,
        customGallery: [...currentDraft.customGallery, ...added].slice(0, MAX_CUSTOM_GALLERY),
        heroImage: firstId,
        showHeroArt: true,
      }))
    }
    const problems: string[] = []
    if (failed.length) problems.push(`Не удалось обработать: ${failed.join(', ')}. Поддерживаются JPG, PNG, WebP, AVIF и GIF.`)
    if (files.length > accepted.length) problems.push(`Можно добавить не больше ${MAX_CUSTOM_GALLERY} своих картинок.`)
    if (problems.length) setGalleryError(problems.join(' '))
  }

  if (!current) {
    return <section className="content-page settings-page">
      <div className="section-heading">
        <div>
          <span className="eyebrow">КОНФИГУРАЦИЯ</span>
          <h1>Настройки</h1>
        </div>
      </div>
      <div className="settings-tiles">
        {SECTIONS.map((item, index) => <button key={item.id} type="button" className="settings-tile" onClick={() => onSectionChange(item.id)}>
          <span className="tile-head">
            <span className="tile-number">0{index + 1}</span>
            <span className="tile-icon"><item.icon size={22} strokeWidth={1.6} /></span>
          </span>
          <span className={item.title.length > 12 ? 'tile-title tile-title-long' : 'tile-title'}>{item.title}</span>
          <span className="tile-summary">
            {sectionSummary(item.id, draft).map((line, lineIndex) => <span key={lineIndex}>{line}</span>)}
          </span>
          <span className="tile-open">Открыть раздел <ArrowRight size={15} /></span>
        </button>)}
      </div>
    </section>
  }

  return <section className="content-page settings-page">
    <div className="section-heading settings-heading">
      <div>
        <button type="button" className="back-button" onClick={() => onSectionChange(null)}><ArrowLeft size={16} />Все разделы</button>
        <span className="eyebrow">НАСТРОЙКИ · РАЗДЕЛ 0{currentIndex + 1}</span>
        <h1>{current.title}</h1>
      </div>
      <div className={`save-status ${saveStatus.state}`} role="status" aria-live="polite">
        {saveStatus.state === 'saving' && <><RefreshCw className="spin" size={15} />Сохранение…</>}
        {(saveStatus.state === 'invalid' || saveStatus.state === 'error') && <><AlertCircle size={15} />{saveStatus.message || 'Не удалось сохранить настройки.'}</>}
      </div>
    </div>

    <form id="settings-form" className="settings-form" onSubmit={(event) => event.preventDefault()}>
      {section === 'server' && <div className="form-grid">
        <label>Название сервера<input value={draft.serverName} onChange={(e) => onChange({ ...draft, serverName: e.target.value })} required /></label>
        <label>Адрес сервера<input value={draft.serverAddress} onChange={(e) => onChange({ ...draft, serverAddress: e.target.value })} placeholder="play.server.ru:25565" /></label>
        <label className="full">URL raw manifest.json<input value={draft.manifestUrl} onChange={(e) => onChange({ ...draft, manifestUrl: e.target.value })} type="url" required /></label>
      </div>}

      {section === 'game' && <div className="form-grid">
        <label>Minecraft<VersionSelect value={draft.minecraftVersion} options={minecraftOptions} onChange={(value) => onChange({ ...draft, minecraftVersion: value, loaderVersion: '' })} loading={minecraftLoading} ariaLabel="Версия Minecraft" emptyText="Не удалось загрузить список версий" /></label>
        <label>Ядро<VersionSelect value={draft.loader} options={loaderOptions} onChange={(value) => onChange({ ...draft, loader: value as LoaderKind, loaderVersion: '' })} ariaLabel="Ядро игры" /></label>
        {draft.loader !== 'vanilla' && <label>Версия {loaderLabel}<VersionSelect value={draft.loaderVersion} options={loaderVersionOptions} onChange={(value) => onChange({ ...draft, loaderVersion: value })} loading={loaderLoading} ariaLabel={`Версия ${loaderLabel}`} emptyText={`Нет версий ${loaderLabel} для ${draft.minecraftVersion}`} /></label>}
      </div>}

      {section === 'launch' && <div className="form-grid">
        <label className="full">Оперативная память: {draft.memoryGb} ГБ<input type="range" min="2" max={maxMemoryGb} step="1" value={Math.min(draft.memoryGb, maxMemoryGb)} onChange={(e) => onChange({ ...draft, memoryGb: Number(e.target.value) })} /></label>
        <label className="toggle-row full"><span><strong>Автовход на сервер</strong><small>Выключено — Minecraft откроется в главном меню, без подключения к серверу. Можно играть в одиночных мирах.</small></span><input type="checkbox" checked={draft.autoConnect} onChange={(e) => onChange({ ...draft, autoConnect: e.target.checked })} /></label>
        <label className="toggle-row full"><span><strong>Скрывать лаунчер</strong><small>После успешного запуска игры</small></span><input type="checkbox" checked={draft.closeOnLaunch} onChange={(e) => onChange({ ...draft, closeOnLaunch: e.target.checked })} /></label>
      </div>}

      {section === 'customize' && <>
        <div className="theme-field">
          <span className="field-label">Тема оформления</span>
          <div className="theme-picker" role="radiogroup" aria-label="Тема оформления">
            {THEMES.map((theme) => <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={draft.theme === theme.id}
              className={draft.theme === theme.id ? 'theme-option selected' : 'theme-option'}
              onClick={() => onChange({ ...draft, theme: theme.id })}
            >
              <span className="theme-swatch" aria-hidden="true">{theme.colors.map((color) => <i key={color} style={{ background: color }} />)}</span>
              <span className="theme-option-label"><strong>{theme.label}</strong>{draft.theme === theme.id && <Check size={15} />}</span>
            </button>)}
          </div>
        </div>

        <div className="gallery-field">
          <div className="gallery-head">
            <div className="gallery-head-copy">
              <span className="field-label">Галерея фонов</span>
              <span className="gallery-count">{images.length} шт. · своих {draft.customGallery.length} из {MAX_CUSTOM_GALLERY}</span>
            </div>
            <button type="button" className="gallery-add" onClick={() => fileInputRef.current?.click()} disabled={uploading || draft.customGallery.length >= MAX_CUSTOM_GALLERY}>
              {uploading ? <RefreshCw className="spin" size={15} /> : <ImagePlus size={15} />}
              {uploading ? 'Обработка…' : 'Добавить свою картинку'}
            </button>
            <input ref={fileInputRef} className="gallery-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" multiple tabIndex={-1} onChange={(e) => void addImages(e.target.files)} aria-label="Добавить свои картинки" />
          </div>
          {galleryError && <p className="gallery-error" role="alert">{galleryError}</p>}
          <div className="gallery-grid" role="radiogroup" aria-label="Фон главного экрана">
            {images.map((image) => {
              const selected = draft.heroImage === image.id
              return <div key={image.id} className={selected ? 'gallery-card selected' : 'gallery-card'}>
                <button type="button" role="radio" aria-checked={selected} className="gallery-pick" onClick={() => pickHeroImage(image.id)} aria-label={`Выбрать фон: ${image.name}`}>
                  <img src={image.src} alt="" loading="lazy" draggable={false} />
                  {image.custom && <span className="gallery-badge">Своя</span>}
                  <span className="gallery-check" aria-hidden="true">{selected && <Check size={14} strokeWidth={3} />}</span>
                </button>
                <div className="gallery-caption">
                  <span>{image.name}</span>
                  {image.custom && <button type="button" className="gallery-remove" onClick={() => removeCustomImage(image.id)} aria-label={`Удалить картинку «${image.name}»`} title="Удалить"><Trash2 size={14} /></button>}
                </div>
              </div>
            })}
          </div>
        </div>

        <div className="form-grid customize-toggles">
          <label className="toggle-row full"><span><strong>Арт на главном экране</strong><small>Показывать выбранный фон на странице запуска.</small></span><input type="checkbox" checked={draft.showHeroArt} onChange={(e) => onChange({ ...draft, showHeroArt: e.target.checked })} /></label>
          <label className="toggle-row full"><span><strong>Анимации интерфейса</strong><small>Плавные переходы и анимации элементов.</small></span><input type="checkbox" checked={draft.uiAnimations} onChange={(e) => onChange({ ...draft, uiAnimations: e.target.checked })} /></label>
        </div>
      </>}
    </form>
  </section>
}
