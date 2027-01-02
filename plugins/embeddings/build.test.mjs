import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readManifest } from '../../src/main/pluginInstall'
import { APP_SYSTEMS, keepRuntimes, replaceImageLibrary } from './build.mjs'

let work
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'brainspace-meaning-build-'))
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

const addRuntime = (system) => {
  mkdirSync(join(work, system), { recursive: true })
  writeFileSync(join(work, system, 'onnxruntime_binding.node'), '')
}

describe('the build of the Meaning plug-in', () => {
  it('has a manifest that names its author, what it does and its permissions', () => {
    expect(readManifest(import.meta.dirname)).toMatchObject({ id: 'embeddings', author: 'BrainSpace', permissions: ['network', 'files'] })
    expect(readManifest(import.meta.dirname).description).not.toBe('')
  })

  it('keeps the libraries of every system the app runs on in a packed plug-in', () => {
    for (const system of [...APP_SYSTEMS, 'linux/riscv64']) addRuntime(system)
    keepRuntimes(work, APP_SYSTEMS)
    for (const system of APP_SYSTEMS) expect(existsSync(join(work, system, 'onnxruntime_binding.node'))).toBe(true)
    expect(existsSync(join(work, 'linux/riscv64'))).toBe(false)
  })

  it('keeps only the libraries of one system otherwise', () => {
    for (const system of APP_SYSTEMS) addRuntime(system)
    keepRuntimes(work, ['linux/x64'])
    expect(readdirSync(work)).toEqual(['linux'])
    expect(readdirSync(join(work, 'linux'))).toEqual(['x64'])
  })

  it('fails when a system has no library', () => {
    for (const system of APP_SYSTEMS.filter((s) => s !== 'win32/arm64')) addRuntime(system)
    expect(() => keepRuntimes(work, APP_SYSTEMS)).toThrow('ONNX Runtime has no library for win32/arm64')
  })

  it('puts a stand-in for the image library that loads on every system', () => {
    mkdirSync(join(work, '@img', 'sharp-darwin-arm64'), { recursive: true })
    mkdirSync(join(work, 'sharp', 'lib'), { recursive: true })
    replaceImageLibrary(work)
    expect(readdirSync(work)).toEqual(['sharp'])
    const sharp = createRequire(import.meta.url)(join(work, 'sharp'))
    expect(() => sharp()).toThrow('does not read images')
  })
})
