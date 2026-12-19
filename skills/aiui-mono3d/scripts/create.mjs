// Node.js · standard library only. Never merge generated examples into an existing directory.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const styles = [
  { id: 'misa', name: 'Misa', detail: '眼镜教练' },
  { id: 'monkey', name: '小猴子', detail: '圆耳吉祥物' },
  { id: 'space', name: '太空伙伴', detail: '科幻头盔' },
  { id: 'tianyi', name: '天翼', detail: '极简表情' },
]
const help = 'node create.mjs <new-directory> [--style misa|monkey|space|tianyi]'
const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8')
const json = obj => JSON.stringify(obj, null, 2) + '\n'

async function main() {
  const { values, positionals } = parseArgs({
    options: { style: { type: 'string', default: 'misa' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true,
  })
  if (values.help) return console.log(help)
  const first = styles.findIndex(s => s.id === values.style)
  if (first === -1 || positionals.length !== 1 || !positionals[0].trim()) throw Error(help)
  const dest = resolve(positionals[0])
  const [license, source, ink, html] = await Promise.all([
    read('LICENSE'), read('assets/mono3d-runner.js'), read('assets/index.ink.in'), read('assets/preview.html.in'),
  ])
  const embedded = source.replace(/^export function createRunner/m, 'function createRunner')
  const fill = template => template.replace('/* __LICENSE__ */', () => '/*\n' + license.trim() + '\n*/')
    .replace('// __RUNNER__', () => embedded)
    .replace('__STYLES__', () => JSON.stringify(styles))
    .replace('__FIRST__', String(first))
  const files = [
    ['LICENSE', license],
    ['mono3d-runner.js', source],
    ['preview.html', fill(html)],
    ['app/agent.json', json({ id: 'develop.rokid.agent.' + randomUUID(), name: 'Mono3D', version: '0.0.1' })],
    ['app/app.json', json({ pages: ['pages/index/index'] })],
    ['app/pages/index/index.ink', fill(ink)],
  ]
  // Atomic directory creation also refuses symlinks and existing empty directories.
  await mkdir(dest)
  await mkdir(join(dest, 'app/pages/index'), { recursive: true })
  for (const [name, value] of files) await writeFile(join(dest, name), value, { flag: 'wx' })
  console.log('Mono3D · ' + styles[first].name + ' · ' + basename(dest))
  for (const file of ['preview.html', 'app', 'mono3d-runner.js']) console.log(join(dest, file))
}
main().catch(error => {
  console.error(error.code === 'EEXIST' ? 'Output already exists. Choose a new directory.'
    : error.code === 'ENOENT' ? 'Parent directory or skill assets missing. Check paths.' : error.message)
  process.exitCode = 1
})
