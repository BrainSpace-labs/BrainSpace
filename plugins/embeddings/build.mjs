import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')

export const APP_SYSTEMS = ['darwin/arm64', 'darwin/x64', 'linux/arm64', 'linux/x64', 'win32/arm64', 'win32/x64']

export function keepRuntimes(bins, systems) {
  for (const os of readdirSync(bins)) {
    for (const arch of readdirSync(join(bins, os))) {
      if (!systems.includes(`${os}/${arch}`)) rmSync(join(bins, os, arch), { recursive: true, force: true })
    }
    if (!readdirSync(join(bins, os)).length) rmSync(join(bins, os), { recursive: true, force: true })
  }
  const missing = systems.filter((system) => !existsSync(join(bins, system, 'onnxruntime_binding.node')))
  if (missing.length) throw new Error(`ONNX Runtime has no library for ${missing.join(', ')}`)
}

export function replaceImageLibrary(modules) {
  const sharp = join(modules, 'sharp')
  rmSync(join(modules, '@img'), { recursive: true, force: true })
  rmSync(sharp, { recursive: true, force: true })
  mkdirSync(sharp, { recursive: true })
  writeFileSync(join(sharp, 'package.json'), `${JSON.stringify({ name: 'sharp', version: '0.0.0', main: 'index.js' }, null, 2)}\n`)
  writeFileSync(join(sharp, 'index.js'), "module.exports = () => {\n  throw new Error('The Meaning plug-in does not read images')\n}\n")
}

function keepNodeBuild(modules) {
  const dist = join(modules, '@huggingface', 'transformers', 'dist')
  for (const file of readdirSync(dist)) {
    if (!/^transformers\.node\.(mjs|cjs)$/.test(file)) rmSync(join(dist, file), { recursive: true, force: true })
  }
}

export async function buildMeaning({ target = join('build', 'plugins', 'embeddings'), pack = false } = {}) {
  const outDir = resolve(root, target)
  const models = join(outDir, 'models')
  const keptModels = join(outDir, '..', '.models-kept')
  if (existsSync(models)) renameSync(models, keptModels)
  try {
    rmSync(outDir, { recursive: true, force: true })
    mkdirSync(outDir, { recursive: true })
    for (const file of ['plugin.json', 'main.mjs', 'package.json']) cpSync(join(here, file), join(outDir, file))
    execFileSync('npm', ['install', '--omit=dev', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock'], {
      cwd: outDir,
      stdio: 'inherit'
    })
    const modules = join(outDir, 'node_modules')
    for (const unused of ['onnxruntime-web', '@types']) rmSync(join(modules, unused), { recursive: true, force: true })
    keepRuntimes(join(modules, 'onnxruntime-node', 'bin', 'napi-v3'), pack ? APP_SYSTEMS : [`${process.platform}/${process.arch}`])
    replaceImageLibrary(modules)
    keepNodeBuild(modules)
    if (!pack) return { outDir, file: null }
    const { packPlugin } = await import('../lib/build.mjs')
    const file = `${outDir}.bsplugin`
    writeFileSync(file, await packPlugin(outDir))
    return { outDir, file }
  } finally {
    if (existsSync(keptModels)) {
      mkdirSync(outDir, { recursive: true })
      renameSync(keptModels, models)
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const { outDir, file } = await buildMeaning({ target: args.find((a) => !a.startsWith('--')), pack: args.includes('--pack') })
  console.log(`plug-in built: ${outDir}${file ? ` and ${file}` : ''}`)
}
