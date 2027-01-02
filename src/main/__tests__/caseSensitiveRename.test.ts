import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => ({ root: '' }))

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  const stored = (path: string): string => disk.root + path.slice(disk.root.length).replace(/\p{Lu}/gu, (letter) => `^${letter}`)
  const shown = (path: string): string => path.replaceAll('^', '')
  const isOnDisk = (value: unknown): value is string => disk.root !== '' && typeof value === 'string' && value.startsWith(disk.root)
  const keepingCaseApart = (call: (...args: unknown[]) => unknown) => (...args: unknown[]) => call(...args.map((arg) => (isOnDisk(arg) ? stored(arg) : arg)))
  const calls = Object.fromEntries(
    Object.entries(fs)
      .filter(([name, value]) => name.endsWith('Sync') && typeof value === 'function')
      .map(([name, value]) => [name, keepingCaseApart(value as (...args: unknown[]) => unknown)])
  ) as unknown as typeof fs
  const list = calls.readdirSync as unknown as (path: string, options?: unknown) => (string | import('node:fs').Dirent)[]
  return {
    ...fs,
    ...calls,
    realpathSync: (path: string) => shown(calls.realpathSync(path)),
    readdirSync: (path: string, options?: unknown) =>
      list(path, options).map((entry) => (typeof entry === 'string' ? shown(entry) : Object.assign(entry, { name: shown(entry.name) })))
  }
})

const { Notes } = await import('../notes')
const { PdfAnnotations } = await import('../pdfAnnotations')

let notes: InstanceType<typeof Notes>
const file = (path: string): string => join(disk.root, path)

beforeEach(() => {
  disk.root = mkdtempSync(join(tmpdir(), 'brainspace-case-'))
  notes = new Notes(disk.root)
})
afterEach(() => {
  rmSync(disk.root, { recursive: true, force: true })
  disk.root = ''
})

describe('on a disk that keeps names apart by letter case', () => {
  it('does not rename a note over another one', () => {
    writeFileSync(file('Study.md'), 'mine')
    writeFileSync(file('study.md'), 'other')
    expect(() => notes.rename('Study.md', 'study')).toThrow('“study.md” already exists')
    expect([readFileSync(file('Study.md'), 'utf8'), readFileSync(file('study.md'), 'utf8')]).toEqual(['mine', 'other'])
  })

  it('does not rename a folder over an empty one', () => {
    for (const folder of ['Study', 'study']) mkdirSync(file(folder))
    expect(() => notes.rename('Study', 'study')).toThrow('“study” already exists')
    expect(readdirSync(disk.root).sort()).toEqual(['Study', 'study'])
  })

  it('does not rename a PDF over another one, and both keep their annotations', () => {
    const pdfs = new PdfAnnotations(notes)
    const mark = { page: 1, kind: 'highlight' as const, color: 'yellow' as const, rects: [], comment: '' }
    for (const path of ['Study.pdf', 'study.pdf']) {
      writeFileSync(file(path), path)
      pdfs.add(path, { ...mark, quote: path })
    }
    expect(() => notes.rename('Study.pdf', 'study')).toThrow('“study.pdf” already exists')
    for (const path of ['Study.pdf', 'study.pdf']) {
      expect(readFileSync(file(path), 'utf8')).toBe(path)
      expect(pdfs.list(path)).toMatchObject([{ quote: path }])
    }
  })

  it('still changes the letter case of a name that only one file has', () => {
    writeFileSync(file('Study.md'), 'mine')
    expect(notes.rename('Study.md', 'study')).toBe('study.md')
    expect(readdirSync(disk.root)).toEqual(['study.md'])
  })
})
