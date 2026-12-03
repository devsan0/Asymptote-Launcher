# Asymptote Launcher 1.21.1 NeoForge

Настольный лаунчер Windows 10/11 x64 для серверной сборки Minecraft 1.21.1 + NeoForge. Синхронизирует моды и конфиги с публичным GitHub-репозиторием, скачивает только изменённые файлы, проверяет SHA-256 и обновляет сам лаунчер через GitHub Releases.

## Возможности

- Только офлайн-профиль по никнейму
- Автоматическая установка Minecraft 1.21.1, NeoForge и Java 21.
- Проверка и дельта-загрузка файлов из GitHub, до четырёх параллельных загрузок.
- Атомарная запись через `.part`: повреждённая загрузка не заменяет рабочий файл.
- Удаляются только ранее управляемые лаунчером файлы, исчезнувшие из манифеста. Пользовательские моды, миры, настройки и скриншоты не удаляются.
- Список модов с включением и выключением через `.disabled`.
- Выбор запуска в главное меню или с автоматическим подключением к серверу.
- Автоматический расчёт лимита RAM, поиск и загрузка Java, журнал запуска.
- Проверка обновлений лаунчера при старте установленной версии.

## Установка для игрока

1. Откройте [Releases](https://github.com/devsan0/Asymptote-Launcher/releases/latest).
2. Скачайте `Asymptote-Setup-*.exe`.
3. Запустите установщик и установите лаунчер.
4. Запустите ярлык **Asymptote 1.21.1** и введите ник.

Дальше лаунчер сам скачает Java, Minecraft, NeoForge и моды. Настройки трогать не нужно: адрес сборки и версия NeoForge уже прописаны.

Файл `Asymptote-1.21.1-*-portable.exe` — переносимый вариант без установки. Он не обновляет сам себя, поэтому для обычной игры лучше установщик.

## Разработка

Требуется [Node.js 22.12+](https://nodejs.org/). Java 21 устанавливать не обязательно: лаунчер найдёт её или скачает автоматически.

```powershell
npm install
npm run dev:desktop
```

Проверка:

```powershell
npm test
npm run typecheck
```

## Сборка

Собрать установщик и portable:

```powershell
npm run dist:win
```

Только установщик:

```powershell
npm run dist:installer
```

Готовые файлы появятся в `release`:

```text
Asymptote-Setup-1.2.0.exe
Asymptote-Setup-1.2.0.exe.blockmap
Asymptote-1.21.1-1.2.0-portable.exe
latest.yml
```

Файлы не подписаны код-сертификатом, поэтому Windows SmartScreen может показать предупреждение.

## Автообновление

Установленная версия при запуске запрашивает:

```text
https://github.com/devsan0/Asymptote-Launcher/releases/latest/download/latest.yml
```

Если версия в `latest.yml` новее локальной, лаунчер скачивает установщик, проверяет SHA-512 и предлагает перезапуститься. Portable-сборка проверку пропускает, потому что работает из временной папки.

Порядок выпуска новой версии:

1. Увеличьте `version` в `package.json`.
2. Закоммитьте изменения.
3. Поставьте тег с той же версией и отправьте его:

```powershell
git tag v1.2.0
git push origin main
git push origin v1.2.0
```

GitHub Actions соберёт установщик, portable и `latest.yml`, затем прикрепит их к Release. Тег должен совпадать с версией в `package.json`.

## GitHub-сборка модов

Моды лежат в отдельном публичном репозитории:

```text
https://github.com/devsan0/List-modpack-MCLauncher-1.21.1
```

Манифест уже прописан в лаунчере по умолчанию:

```text
https://raw.githubusercontent.com/devsan0/List-modpack-MCLauncher-1.21.1/main/manifest.json
```

Чтобы добавить мод:

1. Положите `.jar` в `mods` репозитория сборки.
2. Обновите `manifest.json`: путь, URL, SHA-256, размер и `packVersion`.
3. Закоммитьте изменения.

Лаунчер сам скачает новый мод при следующем запуске или по кнопке «Проверить GitHub» в разделе «Сборка».

Для локальной генерации манифеста:

```powershell
node scripts/generate-manifest.mjs --repo devsan0/List-modpack-MCLauncher-1.21.1 --dir modpack --pack "Asymptote" --version 1.0.1 --neoforge 21.1.268
```

Поддерживаются папки `mods`, `config`, `defaultconfigs`, `resourcepacks`, `shaderpacks`. Версия NeoForge в манифесте должна совпадать с версией сервера.

## Структура

```text
electron/main/       главный процесс, файлы, синхронизация, обновления и запуск
electron/preload.ts  безопасный IPC API
src/                 React-интерфейс и браузерный предпросмотр
modpack/             пример содержимого GitHub-репозитория
scripts/             генератор manifest.json
tests/               тесты безопасности и синхронизации
```

В браузерном предпросмотре используется демонстрационный адаптер: он показывает интерфейс и сценарии, но не запускает настоящий Minecraft. Настоящая синхронизация и игра доступны в Electron.
