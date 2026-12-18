import type { CustomGalleryImage, LauncherSettings } from '../types/launcher'
import { DEFAULT_HERO_IMAGE, MAX_CUSTOM_IMAGE_CHARS } from './galleryCatalog'
import landscape from '../assets/asymptote-aeronautics.png'
import gallery01 from '../assets/gallery/gallery-01.jpg'
import gallery02 from '../assets/gallery/gallery-02.jpg'
import gallery03 from '../assets/gallery/gallery-03.jpg'
import gallery04 from '../assets/gallery/gallery-04.jpg'
import gallery05 from '../assets/gallery/gallery-05.jpg'
import gallery06 from '../assets/gallery/gallery-06.jpg'
import gallery07 from '../assets/gallery/gallery-07.jpg'
import gallery08 from '../assets/gallery/gallery-08.jpg'
import gallery09 from '../assets/gallery/gallery-09.jpg'
import gallery10 from '../assets/gallery/gallery-10.jpg'

export interface GalleryImage {
  id: string
  name: string
  src: string
  custom?: boolean
}

export const BUILTIN_GALLERY: GalleryImage[] = [
  { id: 'default', name: 'Аэронавтика', src: landscape },
  { id: 'gallery-01', name: 'Закат над долиной', src: gallery01 },
  { id: 'gallery-02', name: 'Сумерки над бездной', src: gallery02 },
  { id: 'gallery-03', name: 'Лиловые сумерки', src: gallery03 },
  { id: 'gallery-04', name: 'Полёт над озером', src: gallery04 },
  { id: 'gallery-05', name: 'Ночной дозор', src: gallery05 },
  { id: 'gallery-06', name: 'Курс на сакуру', src: gallery06 },
  { id: 'gallery-07', name: 'Огни деревни', src: gallery07 },
  { id: 'gallery-08', name: 'Сакуровая долина', src: gallery08 },
  { id: 'gallery-09', name: 'Ночной полёт', src: gallery09 },
  { id: 'gallery-10', name: 'Закат в сакуре', src: gallery10 },
]

type HeroSettings = Pick<LauncherSettings, 'heroImage' | 'customGallery'>

export function galleryImages(custom: CustomGalleryImage[]): GalleryImage[] {
  return [
    ...BUILTIN_GALLERY,
    ...custom.map((image) => ({ id: image.id, name: image.name, src: image.dataUrl, custom: true })),
  ]
}

export function resolveHeroImage(settings: HeroSettings): string {
  if (settings.heroImage === DEFAULT_HERO_IMAGE) return BUILTIN_GALLERY[0].src
  const builtin = BUILTIN_GALLERY.find((image) => image.id === settings.heroImage)
  if (builtin) return builtin.src
  return settings.customGallery.find((image) => image.id === settings.heroImage)?.dataUrl || BUILTIN_GALLERY[0].src
}

export function heroImageName(settings: HeroSettings): string {
  return BUILTIN_GALLERY.find((image) => image.id === settings.heroImage)?.name
    || settings.customGallery.find((image) => image.id === settings.heroImage)?.name
    || BUILTIN_GALLERY[0].name
}

const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'])

/** Reads a user image, downscales it and re-encodes it as JPEG so it can live inside settings. */
export async function prepareGalleryImage(file: File): Promise<string> {
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) throw new Error('Формат не поддерживается')
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = objectUrl
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Не удалось прочитать изображение')
    const attempts: [number, number][] = [[1920, 0.82], [1600, 0.76], [1280, 0.7], [1024, 0.66]]
    for (const [maxSide, quality] of attempts) {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
      const width = Math.max(1, Math.round(image.naturalWidth * scale))
      const height = Math.max(1, Math.round(image.naturalHeight * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas недоступен')
      context.fillStyle = '#06140f'
      context.fillRect(0, 0, width, height)
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/jpeg', quality)
      if (dataUrl.length <= MAX_CUSTOM_IMAGE_CHARS) return dataUrl
    }
    throw new Error('Слишком большой файл')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
