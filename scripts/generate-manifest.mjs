#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const args = process.argv.slice(2)
function option(name, fallback = '') {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const repo = option('repo', process.env.GITHUB_REPOSITORY)
const branch = option('branch', 'main')
const root = path.resolve(option('dir', 'modpack'))
const packName = option('pack', 'Серверная сборка')
const packVersion = option('version', new Date().toISOString().slice(0, 10))
const neoForgeVersion = option('neoforge', '21.1.216')
if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
  console.error('Использование: node scripts/generate-manifest.mjs --repo OWNER/REPO --dir modpack --version 1.0.0 --neoforge 21.1.xxx')
  process.exit(1)
}
const roots = ['mods', 'config', 'defaultconfigs', 'resourcepacks', 'shaderpacks']
const files = []
function scan(directory) {
  if (!fs.existsSync(directory)) return
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) scan(absolute)
    else if (entry.isFile() && !entry.name.startsWith('.')) {
      const relative = path.relative(root, absolute).split(path.sep).join('/')
      const data = fs.readFileSync(absolute)
      const encoded = relative.split('/').map(encodeURIComponent).join('/')
      files.push({
        path: relative,
        url: `https://raw.githubusercontent.com/${repo}/${branch}/${encoded}`,
        sha256: crypto.createHash('sha256').update(data).digest('hex'),
        size: data.length,
      })
    }
  }
}
roots.forEach((directory) => scan(path.join(root, directory)))
files.sort((a, b) => a.path.localeCompare(b.path))
const manifest = { schemaVersion: 1, packName, packVersion, minecraftVersion: '1.21.1', loader: 'neoforge', loaderVersion: neoForgeVersion, changelog: '', files }
const output = path.join(root, 'manifest.json')
fs.writeFileSync(output, JSON.stringify(manifest, null, 2) + '\n')
console.log(`Создан ${output}: ${files.length} файлов, ${(files.reduce((sum, file) => sum + file.size, 0) / 1024 / 1024).toFixed(1)} МБ`)
