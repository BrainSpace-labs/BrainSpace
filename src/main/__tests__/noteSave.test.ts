import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const otherEditor = vi.hoisted(() => ({ whileFlushing: [] as (() => void)[] }))

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    fsyncSync: (fd: number) => {
      fs.fsyncSync(fd)
      otherEditor.whileFlushing.shift()?.()
    }
  }
})

const { Notes } = await import('../notes')

let root: string
let notes: InstanceType<typeof Notes>
const onDisk = (name: string): string => readFileSync(join(root, name), 'utf8')
const saves = (name: string, text: string) => () => writeFileSync(join(root, name), text)
const conflicts = (): string[] => readdirSync(root).filter((name) => name.includes('(conflict'))

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'brainspace-note-save-'))
  notes = new Notes(root)
  writeFileSync(join(root, 'A.md'), 'one\ntwo\nthree')
})
afterEach(() => {
  otherEditor.whileFlushing = []
  rmSync(root, { recursive: true, force: true })
})

it('merges an edit another program makes while the note is being saved', () => {
  otherEditor.whileFlushing = [saves('A.md', 'one\ntwo\nthree outside')]
  expect(notes.save('A.md', 'one typed\ntwo\nthree', 'one\ntwo\nthree')).toBe('one typed\ntwo\nthree outside')
  expect(onDisk('A.md')).toBe('one typed\ntwo\nthree outside')
  expect(readdirSync(root)).toEqual(['A.md'])
})

it('keeps an edit of the same line made while the note is being saved as a conflict copy', () => {
  const onConflict = vi.fn()
  otherEditor.whileFlushing = [saves('A.md', 'one outside\ntwo\nthree')]
  expect(notes.save('A.md', 'one typed\ntwo\nthree', 'one\ntwo\nthree', onConflict)).toBe('one typed\ntwo\nthree')
  expect(onDisk('A.md')).toBe('one typed\ntwo\nthree')
  expect(conflicts().map(onDisk)).toEqual(['one outside\ntwo\nthree'])
  expect(onConflict).toHaveBeenCalledOnce()
})

it('keeps one conflict copy, with the last version, when the file changes again while the conflict is saved', () => {
  writeFileSync(join(root, 'A.md'), 'one outside')
  otherEditor.whileFlushing = [saves('A.md', 'one outside again')]
  notes.save('A.md', 'one typed', 'one')
  expect(onDisk('A.md')).toBe('one typed')
  expect(conflicts().map(onDisk)).toEqual(['one outside again'])
})

it('stops trying when the file changes every time, and keeps the version it replaces', () => {
  let edits = 0
  const edit = (): void => saves('A.md', `one\ntwo\nthree ${++edits}`)()
  otherEditor.whileFlushing = Array.from({ length: 5 }, () => edit)
  expect(notes.save('A.md', 'one typed\ntwo\nthree', 'one\ntwo\nthree')).toBe('one typed\ntwo\nthree 5')
  expect(onDisk('A.md')).toBe('one typed\ntwo\nthree 5')
  expect(conflicts().map(onDisk)).toEqual(['one\ntwo\nthree 5'])
})

it('does not bring back a note that is deleted while it is being saved', () => {
  otherEditor.whileFlushing = [() => rmSync(join(root, 'A.md'))]
  expect(() => notes.save('A.md', 'typed', 'one\ntwo\nthree')).toThrow('moved or deleted')
  expect(readdirSync(root)).toEqual([])
})

it('keeps an edit another program makes while the links in the note are updated', () => {
  writeFileSync(join(root, 'Target.md'), '')
  writeFileSync(join(root, 'A.md'), 'See [[Target]]')
  otherEditor.whileFlushing = [saves('A.md', 'See [[Target]] and more')]
  notes.rename('Target.md', 'Goal')
  expect(onDisk('A.md')).toBe('See [[Goal]] and more')
})
