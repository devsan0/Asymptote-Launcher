import { describe, expect, it } from 'vitest'
import {
  createVersionPreset,
  findActiveVersionPreset,
  MAX_VERSION_PRESETS,
  nextVersionPresetName,
  normalizeVersionPresets,
} from '../src/lib/versionPresets'
import type { LauncherSettings, VersionPreset } from '../src/types/launcher'

const current = {
  minecraftVersion: '1.21.1',
  loader: 'neoforge' as const,
  loaderVersion: '21.1.268',
}

function settingsLike(value: typeof current): Pick<LauncherSettings, 'minecraftVersion' | 'loader' | 'loaderVersion'> {
  return value
}

describe('version presets', () => {
  it('normalizes saved presets and drops invalid entries', () => {
    const presets = normalizeVersionPresets([
      { id: 'preset-abcdef', name: ' Neo 1.21.1 ', minecraftVersion: '1.21.1', loader: 'neoforge', loaderVersion: '21.1.268' },
      { id: 'preset-abcdef', name: 'Duplicate id', minecraftVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' },
      { id: 'preset-vanilla1', name: '', minecraftVersion: '1.20.1', loader: 'vanilla', loaderVersion: 'ignored' },
      { id: 'preset-invalid', name: 'Bad', minecraftVersion: 'not valid!', loader: 'fabric', loaderVersion: '' },
      { id: 'preset-badloader', name: 'Bad loader', minecraftVersion: '1.21.1', loader: 'quilt', loaderVersion: '' },
      null,
    ])
    expect(presets).toEqual([
      { id: 'preset-abcdef', name: 'Neo 1.21.1', minecraftVersion: '1.21.1', loader: 'neoforge', loaderVersion: '21.1.268' },
      { id: 'preset-vanilla1', name: 'Мой набор', minecraftVersion: '1.20.1', loader: 'vanilla', loaderVersion: '' },
    ])
  })

  it('caps the number of stored presets', () => {
    const many = Array.from({ length: MAX_VERSION_PRESETS + 3 }, (_, index) => ({
      id: `preset-test-${index}`,
      name: `Set ${index}`,
      minecraftVersion: '1.21.1',
      loader: 'neoforge',
      loaderVersion: '21.1.268',
    }))
    expect(normalizeVersionPresets(many)).toHaveLength(MAX_VERSION_PRESETS)
  })

  it('creates a preset from the selected versions and skips duplicates', () => {
    const created = createVersionPreset(current, [])
    expect(created).not.toBeNull()
    expect(created).toMatchObject({ name: 'Мой набор', ...current })
    expect(created?.id).toMatch(/^preset-/)

    const existing = [created as VersionPreset]
    expect(createVersionPreset(current, existing)).toBeNull()

    const other = createVersionPreset({ minecraftVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' }, existing)
    expect(other).toMatchObject({ name: 'Мой набор 2', minecraftVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' })
    expect(nextVersionPresetName(existing as VersionPreset[])).toBe('Мой набор 2')
  })

  it('does not create more presets than the limit', () => {
    const full: VersionPreset[] = Array.from({ length: MAX_VERSION_PRESETS }, (_, index) => ({
      id: `preset-test-${index}`,
      name: `Set ${index}`,
      minecraftVersion: '1.21.0',
      loader: 'forge',
      loaderVersion: '1.0.0',
    }))
    expect(createVersionPreset(current, full)).toBeNull()
  })

  it('finds the active preset by matching all version fields', () => {
    const list: VersionPreset[] = [
      { id: 'preset-neo1211', name: 'Neo', minecraftVersion: '1.21.1', loader: 'neoforge', loaderVersion: '21.1.268' },
      { id: 'preset-forge1201', name: 'Forge', minecraftVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' },
    ]
    expect(findActiveVersionPreset(list, current)?.id).toBe('preset-neo1211')
    expect(findActiveVersionPreset(list, settingsLike({ minecraftVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' }))?.id).toBe('preset-forge1201')
    expect(findActiveVersionPreset(list, settingsLike({ minecraftVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.1' }))).toBeUndefined()
  })
})
