import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AlertCircle, ArrowLeft, ArrowRight, Box, Check, ImagePlus, Palette, Plus, RefreshCw, Rocket, Server, Trash2, type LucideIcon } from 'lucide-react'
import VersionSelect, { type VersionOption } from './VersionSelect'
import { LOADER_LABELS } from '../lib/loaderLabels'
import { galleryImages, heroImageName, prepareGalleryImage } from '../lib/gallery'
import { createCustomImageId, DEFAULT_HERO_IMAGE, MAX_CUSTOM_GALLERY } from '../lib/galleryCatalog'
import { BUILTIN_THEMES, buildThemeVars, createCustomTheme, DEFAULT_THEME, MAX_CUSTOM_THEMES, MAX_THEME_NAME, themeLabel, themePalette } from '../lib/themeCatalog'
import { createVersionPreset, findActiveVersionPreset, MAX_VERSION_PRESETS, MAX_VERSION_PRESET_NAME } from '../lib/versionPresets'
import type { CustomGalleryImage, CustomTheme, CustomThemeId, LauncherSettings, LauncherTheme, LoaderKind, VersionPreset } from '../types/launcher'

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
      return [
        draft.serverName.trim() || 'Asymptote',
        draft.serverAddress.trim() || hostOf(draft.manifestUrl),
        draft.downloadMods ? 'Моды из репозитория · вкл' : 'Моды из репозитория · выкл',
      ]
    case 'game':
      return [
        `Minecraft ${draft.minecraftVersion}`,
        `${LOADER_LABELS[draft.loader]}${draft.loaderVersion ? ` ${draft.loaderVersion}` : draft.loader === 'vanilla' ? '' : ' · авто'}`,
        draft.versionPresets.length ? `Наборы версий · ${draft.versionPresets.length}` : 'Наборы версий · нет',
      ]
    case 'launch':
      return [`${draft.memoryGb} ГБ оперативной памяти`, draft.autoConnect ? 'Автовход на сервер' : 'Автовход выключен']
    case 'customize':
      return [
        `Тема · ${themeLabel(draft.theme, draft.customThemes)}`,
        `Фон · ${draft.showHeroArt ? heroImageName(draft) : 'выключен'}`,
        `Анимации ${draft.uiAnimations ? 'вкл' : 'выкл'}`,
      ]
  }
}

interface ThemeColorFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
}

function ThemeColorField({ label, value, onChange }: ThemeColorFieldProps) {
  const [text, setText] = useState(value)

  useEffect(() => {
    setText(value)
  }, [value])

  const commit = (raw: string) => {
    const trimmed = raw.trim()
    const candidate = (trimmed.startsWith('#') ? trimmed : `#${trimmed}`).toUpperCase()
    if (/^#[0-9A-F]{6}$/.test(candidate)) {
      setText(candidate)
      if (candidate !== value) onChange(candidate)
    } else {
      setText(value)
    }
  }

  const pick = (next: string) => {
    const upper = next.toUpperCase()
    setText(upper)
    onChange(upper)
  }

  return <div className="theme-color-field">
    <span className="theme-color-label">{label}</span>
    <span className="theme-color-input">
      <input type="color" value={value} onChange={(e) => pick(e.target.value)} aria-label={`${label}: выбрать цвет`} />
      <input
        type="text"
        className="theme-hex"
        value={text}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit(e.currentTarget.value)
          }
        }}
        aria-label={`${label}: HEX-код`}
      />
    </span>
  </div>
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
  const heroPreview = images.find((image) => image.id === draft.heroImage)?.src || images[0].src
  const activeCustomTheme = draft.customThemes.find((theme) => theme.id === draft.theme)
  const customThemeLimitReached = draft.customThemes.length >= MAX_CUSTOM_THEMES
  const themePreviewVars = activeCustomTheme ? buildThemeVars(activeCustomTheme) as unknown as CSSProperties : undefined
  const activePreset = findActiveVersionPreset(draft.versionPresets, draft)
  const presetLimitReached = draft.versionPresets.length >= MAX_VERSION_PRESETS

  const loaderLabel = LOADER_LABELS[draft.loader]
  const current = section ? SECTIONS.find((item) => item.id === section) || null : null
  const currentIndex = section ? SECTIONS.findIndex((item) => item.id === section) : -1

  const pickTheme = (id: LauncherTheme) => {
    onChange((currentDraft) => ({ ...currentDraft, theme: id }))
  }

  const addCustomTheme = () => {
    onChange((currentDraft) => {
      if (currentDraft.customThemes.length >= MAX_CUSTOM_THEMES) return currentDraft
      const created = createCustomTheme(themePalette(currentDraft.theme, currentDraft.customThemes), currentDraft.customThemes)
      return { ...currentDraft, customThemes: [...currentDraft.customThemes, created], theme: created.id }
    })
  }

  const updateCustomTheme = (id: CustomThemeId, patch: Partial<Omit<CustomTheme, 'id'>>) => {
    onChange((currentDraft) => ({
      ...currentDraft,
      customThemes: currentDraft.customThemes.map((theme) => theme.id === id ? { ...theme, ...patch } : theme),
    }))
  }

  const removeCustomTheme = (id: CustomThemeId) => {
    onChange((currentDraft) => ({
      ...currentDraft,
      customThemes: currentDraft.customThemes.filter((theme) => theme.id !== id),
      theme: currentDraft.theme === id ? DEFAULT_THEME : currentDraft.theme,
    }))
  }

  const addVersionPreset = () => {
    onChange((currentDraft) => {
      const created = createVersionPreset(currentDraft, currentDraft.versionPresets)
      return created ? { ...currentDraft, versionPresets: [...currentDraft.versionPresets, created] } : currentDraft
    })
  }

  const applyVersionPreset = (preset: VersionPreset) => {
    onChange((currentDraft) => ({
      ...currentDraft,
      minecraftVersion: preset.minecraftVersion,
      loader: preset.loader,
      loaderVersion: preset.loaderVersion,
    }))
  }

  const renameVersionPreset = (id: string, name: string) => {
    onChange((currentDraft) => ({
      ...currentDraft,
      versionPresets: currentDraft.versionPresets.map((preset) => preset.id === id ? { ...preset, name } : preset),
    }))
  }

  const removeVersionPreset = (id: string) => {
    onChange((currentDraft) => ({
      ...currentDraft,
      versionPresets: currentDraft.versionPresets.filter((preset) => preset.id !== id),
    }))
  }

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
        <label className="toggle-row full">
          <span><strong>Скачивать моды из репозитория</strong><small>Если выключено, лаунчер будет скачивать только конфиги и не будет трогать папку mods — можно ставить свои моды. По умолчанию включено.</small></span>
          <input type="checkbox" checked={draft.downloadMods} onChange={(e) => onChange({ ...draft, downloadMods: e.target.checked })} />
        </label>
      </div>}

      {section === 'game' && <>
        <div className="form-grid">
          <label>Minecraft<VersionSelect value={draft.minecraftVersion} options={minecraftOptions} onChange={(value) => onChange({ ...draft, minecraftVersion: value, loaderVersion: '' })} loading={minecraftLoading} ariaLabel="Версия Minecraft" emptyText="Не удалось загрузить список версий" /></label>
          <label>Ядро<VersionSelect value={draft.loader} options={loaderOptions} onChange={(value) => onChange({ ...draft, loader: value as LoaderKind, loaderVersion: '' })} ariaLabel="Ядро игры" /></label>
          {draft.loader !== 'vanilla' && <label>Версия {loaderLabel}<VersionSelect value={draft.loaderVersion} options={loaderVersionOptions} onChange={(value) => onChange({ ...draft, loaderVersion: value })} loading={loaderLoading} ariaLabel={`Версия ${loaderLabel}`} emptyText={`Нет версий ${loaderLabel} для ${draft.minecraftVersion}`} /></label>}
        </div>

        <div className="preset-field">
          <div className="preset-head">
            <div>
              <span className="field-label">Наборы версий</span>
              <small className="preset-note">Сохраняйте комбинации Minecraft и ядра и переключайтесь между ними одним кликом.</small>
            </div>
          </div>
          <div className="theme-picker preset-picker" role="group" aria-label="Наборы версий">
            {draft.versionPresets.map((preset) => {
              const selected = activePreset?.id === preset.id
              return <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                className={selected ? 'theme-option preset-option selected' : 'theme-option preset-option'}
                onClick={() => applyVersionPreset(preset)}
              >
                <span className="preset-option-title">
                  <strong>{preset.name}</strong>
                  <small>Minecraft {preset.minecraftVersion} · {LOADER_LABELS[preset.loader]}{preset.loaderVersion ? ` ${preset.loaderVersion}` : preset.loader === 'vanilla' ? '' : ' · авто'}</small>
                </span>
                <span className="preset-option-tail">{selected && <Check size={15} />}</span>
              </button>
            })}
            <button
              type="button"
              className="theme-option theme-create"
              onClick={addVersionPreset}
              disabled={presetLimitReached || Boolean(activePreset)}
              aria-label="Создать набор версий"
              title={presetLimitReached ? `Достигнут лимит: ${MAX_VERSION_PRESETS} наборов` : activePreset ? 'Текущие версии уже сохранены в наборе' : 'Сохранить текущие версии как набор'}
            >
              <span className="theme-create-art" aria-hidden="true"><Plus size={22} /></span>
              <span className="theme-option-label"><strong>Создать набор</strong></span>
            </button>
          </div>
          {presetLimitReached && <p className="theme-limit">Достигнут лимит наборов: {MAX_VERSION_PRESETS}.</p>}
        </div>

        {activePreset && <div className="theme-builder preset-builder">
          <div className="theme-builder-head">
            <div className="theme-builder-copy">
              <span className="field-label">Настройка набора</span>
              <small className="theme-builder-note">Переименуйте набор или удалите его. Чтобы изменить версии набора, выберите нужные версии выше и создайте новый набор.</small>
            </div>
            <button type="button" className="theme-delete" onClick={() => removeVersionPreset(activePreset.id)}>
              <Trash2 size={14} />Удалить набор
            </button>
          </div>
          <label className="theme-name-field">
            Название набора
            <input
              value={activePreset.name}
              maxLength={MAX_VERSION_PRESET_NAME}
              placeholder="Мой набор"
              onChange={(e) => renameVersionPreset(activePreset.id, e.target.value)}
            />
          </label>
        </div>}
      </>}

      {section === 'launch' && <div className="form-grid">
        <label className="full">Оперативная память: {draft.memoryGb} ГБ<input type="range" min="2" max={maxMemoryGb} step="1" value={Math.min(draft.memoryGb, maxMemoryGb)} onChange={(e) => onChange({ ...draft, memoryGb: Number(e.target.value) })} /></label>
        <label className="toggle-row full"><span><strong>Автовход на сервер</strong><small>Выключено — Minecraft откроется в главном меню, без подключения к серверу. Можно играть в одиночных мирах.</small></span><input type="checkbox" checked={draft.autoConnect} onChange={(e) => onChange({ ...draft, autoConnect: e.target.checked })} /></label>
        <label className="toggle-row full"><span><strong>Скрывать лаунчер</strong><small>После успешного запуска игры</small></span><input type="checkbox" checked={draft.closeOnLaunch} onChange={(e) => onChange({ ...draft, closeOnLaunch: e.target.checked })} /></label>
      </div>}

      {section === 'customize' && <>
        <div className="theme-field">
          <span className="field-label">Тема оформления</span>
          <div className="theme-picker" role="group" aria-label="Тема оформления">
            {BUILTIN_THEMES.map((theme) => {
              const selected = draft.theme === theme.id
              const colors = [theme.palette.background, theme.palette.accent, theme.palette.accentDeep, theme.palette.text]
              return <button
                key={theme.id}
                type="button"
                aria-pressed={selected}
                className={selected ? 'theme-option selected' : 'theme-option'}
                onClick={() => pickTheme(theme.id)}
              >
                <span className="theme-swatch" aria-hidden="true">{colors.map((color, index) => <i key={index} style={{ background: color }} />)}</span>
                <span className="theme-option-label"><strong>{theme.label}</strong>{selected && <Check size={15} />}</span>
              </button>
            })}
            {draft.customThemes.map((theme) => {
              const selected = draft.theme === theme.id
              const colors = [theme.background, theme.accent, theme.accentDeep, theme.text]
              return <button
                key={theme.id}
                type="button"
                aria-pressed={selected}
                className={selected ? 'theme-option selected' : 'theme-option'}
                onClick={() => pickTheme(theme.id)}
              >
                <span className="theme-swatch" aria-hidden="true">{colors.map((color, index) => <i key={index} style={{ background: color }} />)}</span>
                <span className="theme-option-label">
                  <strong>{theme.name.trim() || 'Своя тема'}</strong>
                  <span className="theme-option-tail"><span className="theme-badge">Своя</span>{selected && <Check size={15} />}</span>
                </span>
              </button>
            })}
            <button
              type="button"
              className="theme-option theme-create"
              onClick={addCustomTheme}
              disabled={customThemeLimitReached}
              aria-label="Создать свою тему"
              title={customThemeLimitReached ? `Достигнут лимит: ${MAX_CUSTOM_THEMES} своих тем` : 'Создать свою тему'}
            >
              <span className="theme-create-art" aria-hidden="true"><Plus size={22} /></span>
              <span className="theme-option-label"><strong>Создать тему</strong></span>
            </button>
          </div>
          {customThemeLimitReached && <p className="theme-limit">Достигнут лимит своих тем: {MAX_CUSTOM_THEMES}.</p>}
        </div>

        {activeCustomTheme && <div className="theme-builder">
          <div className="theme-builder-head">
            <div className="theme-builder-copy">
              <span className="field-label">Настройка своей темы</span>
              <small className="theme-builder-note">Меняйте цвета — превью и лаунчер обновятся автоматически.</small>
            </div>
            <button type="button" className="theme-delete" onClick={() => removeCustomTheme(activeCustomTheme.id)}>
              <Trash2 size={14} />Удалить тему
            </button>
          </div>
          <div className="theme-builder-grid">
            <div className="theme-builder-controls">
              <label className="theme-name-field">
                Название темы
                <input
                  value={activeCustomTheme.name}
                  maxLength={MAX_THEME_NAME}
                  placeholder="Моя тема"
                  onChange={(e) => updateCustomTheme(activeCustomTheme.id, { name: e.target.value })}
                />
              </label>
              <div className="theme-color-grid">
                <ThemeColorField label="Фон" value={activeCustomTheme.background} onChange={(value) => updateCustomTheme(activeCustomTheme.id, { background: value })} />
                <ThemeColorField label="Акцент" value={activeCustomTheme.accent} onChange={(value) => updateCustomTheme(activeCustomTheme.id, { accent: value })} />
                <ThemeColorField label="Тёмный акцент" value={activeCustomTheme.accentDeep} onChange={(value) => updateCustomTheme(activeCustomTheme.id, { accentDeep: value })} />
                <ThemeColorField label="Текст" value={activeCustomTheme.text} onChange={(value) => updateCustomTheme(activeCustomTheme.id, { text: value })} />
              </div>
            </div>
            <div className="theme-preview" style={themePreviewVars} role="img" aria-label="Предпросмотр темы">
              <div className="theme-preview-window" aria-hidden="true">
                <div className="theme-preview-side">
                  <span className="theme-preview-brand"><Palette size={12} />ASYMPTOTE</span>
                  <span className="theme-preview-nav active">Играть</span>
                  <span className="theme-preview-nav">Сборка</span>
                  <span className="theme-preview-nav">Настройки</span>
                </div>
                <div className="theme-preview-main">
                  <div className="theme-preview-top"><span>СЕРВЕР</span><strong>{draft.serverName.trim() || 'Asymptote'}</strong></div>
                  <div className="theme-preview-body">
                    <span className="theme-preview-eyebrow">ДОБРО ПОЖАЛОВАТЬ</span>
                    <strong className="theme-preview-title">Asymptote</strong>
                    <span className="theme-preview-desc">Так будет выглядеть лаунчер в вашей теме.</span>
                    <span className="theme-preview-actions"><span className="theme-preview-play">ИГРАТЬ</span><span className="theme-preview-secondary">Обновления</span></span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>}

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

        <div className="hero-shade-field">
          <div className="hero-shade-preview">
            <span className="hero-preview-bg" style={{ backgroundImage: `url("${heroPreview}")`, opacity: 1 - draft.heroTransparency / 100 }} />
            <span className="hero-shade" />
            <span className="hero-dim" style={{ opacity: draft.heroShade / 100 }} />
            <div className="hero-preview-controls">
              <label className="hero-slider-row">
                <span className="hero-slider-head"><span>Затенение</span><strong>{draft.heroShade}%</strong></span>
                <input type="range" min="0" max="100" step="1" value={draft.heroShade} onChange={(e) => onChange({ ...draft, heroShade: Number(e.target.value) })} />
              </label>
              <label className="hero-slider-row">
                <span className="hero-slider-head"><span>Прозрачность</span><strong>{draft.heroTransparency}%</strong></span>
                <input type="range" min="0" max="100" step="1" value={draft.heroTransparency} onChange={(e) => onChange({ ...draft, heroTransparency: Number(e.target.value) })} />
              </label>
            </div>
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
