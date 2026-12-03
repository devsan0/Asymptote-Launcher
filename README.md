# Asymptote Launcher 1.21.1 NeoForge

Лаунчер Windows 10/11 x64 для Minecraft 1.21.1 + NeoForge. Синхронизирует моды и конфиги с GitHub, докачивает изменённые файлы, проверяет SHA-256, обновляет сам себя через GitHub Releases.

## Возможности

- Офлайн-профиль по никнейму
- Автоустановка Minecraft 1.21.1, NeoForge, Java 21
- Дельта-загрузка из GitHub, до 4 параллельных загрузок
- Атомарная запись через `.part`
- Удаляет только ранее управляемые файлы, исчезнувшие из манифеста
- Включение/выключение модов через `.disabled`
- Запуск в главное меню или с автоподключением к серверу
- Авто-лимит RAM, поиск/загрузка Java, журнал запуска
- Проверка обновлений лаунчера при старте

## Установка

1. Скачайте `Asymptote-Setup-*.exe` из [Releases](https://github.com/devsan0/Asymptote-Launcher/releases/latest).
2. Установите и запустите ярлык **Asymptote 1.21.1**.
3. Введите ник.

`Asymptote-1.21.1-*-portable.exe` — переносимый вариант без самообновления.

## Разработка

Нужен Node.js 22.12+. Java 21 ставится автоматически.

```powershell
npm install
npm run dev:desktop
npm test
npm run typecheck
