import { createHash } from 'node:crypto'
import { readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { PdfAnnotations } from '../../main/pdfAnnotations'
import type { PdfAnnotation, PdfAnnotationInput } from '../../shared/pdfs'
import { remove, text } from './libraryHarness'
import { ChangeLog } from '../changeLog'
import { PeopleBench, type PersonDevice } from './spacesHarness'

const [HERS, HIS] = ['Uni/Slides.pdf', 'Course/Slides.pdf']
const MARK: PdfAnnotationInput = { page: 1, kind: 'note', color: 'yellow', rects: [{ x: 0.1, y: 0.1, w: 0, h: 0 }], quote: '', comment: 'Test' }

let people: PeopleBench
let ada: PersonDevice
let bob: PersonDevice
let doc: string

const marks = (d: PersonDevice): PdfAnnotations => new PdfAnnotations(d.notes)
const hers = (): PdfAnnotation[] => marks(ada).list(HERS)
const his = (): PdfAnnotation[] => marks(bob).list(HIS)
const add = (comment: string): string => marks(ada).add(HERS, { ...MARK, comment }).id

beforeEach(async () => {
  people = new PeopleBench()
  ada = people.person('ada')
  bob = people.person('bob')
  people.bench.put(ada, HERS, new Uint8Array([1, 2, 3]))
  await people.sync(ada)
  doc = await people.share(ada, 'Uni')
})
afterEach(() => people.close())

const member = async (role: 'write' | 'read' = 'write'): Promise<void> => {
  await people.sync(bob)
  await people.join(bob, doc, 'Course', role)
  await people.settle(bob, ada)
}

it('brings a new, changed, moved, deleted and restored mark over with one sync on each side', async () => {
  await member()
  const id = add('Test')
  await people.sync(ada, bob)
  expect(his()).toEqual(hers())
  marks(ada).update(HERS, id, { color: 'green', comment: 'More', rects: [{ x: 0.5, y: 0.5, w: 0, h: 0 }] })
  await people.sync(ada, bob)
  expect(his()).toMatchObject([{ id, color: 'green', comment: 'More', rects: [{ x: 0.5 }] }])
  const [mark] = hers()
  marks(ada).delete(HERS, id)
  await people.sync(ada, bob)
  expect(his()).toEqual([])
  marks(ada).restoreAnnotation(HERS, mark)
  await people.sync(ada, bob)
  expect(his()).toEqual([mark])
})

it('names the PDF whose marks came', async () => {
  await member()
  const log = new ChangeLog()
  bob.library = log.watching(bob.library) as typeof bob.library
  people.bench.start(bob)
  bob.engine.setUser('bob')
  add('Test')
  await people.sync(ada, bob)
  expect(log.take()).toEqual({ cards: false, settings: false, tree: false, written: [HIS] })
})

it('sees a mark that changed within the same tick of the clock', () => {
  const id = add('a')
  const at = new Date(1_700_000_000_000)
  const file = join(ada.root, '.pdf-annotations')
  const stamp = (): void => {
    for (const name of ada.library['annotationFiles']()) utimesSync(join(file, name[0]), at, at)
  }
  stamp()
  const before = ada.library.signature()
  marks(ada).update(HERS, id, { comment: 'b' })
  stamp()
  expect(ada.library.signature()).not.toBe(before)
})

it('brings marks also when their PDF is still downloading', async () => {
  add('Test')
  await people.sync(ada, bob)
  const held = new Map(people.server.media)
  people.server.media.clear()
  await people.join(bob, doc, 'Course')
  await people.settle(bob)
  for (const [key, data] of held) people.server.media.set(key, data)
  await people.settle(bob)
  expect(his()).toMatchObject([{ comment: 'Test' }])
  await people.settle(ada)
  expect(hers()).toHaveLength(1)
})

it('keeps both when two people change different marks at once', async () => {
  add('one')
  add('two')
  await member()
  marks(ada).update(HERS, hers()[0].id, { comment: 'one of ada' })
  marks(bob).update(HIS, his()[1].id, { comment: 'two of bob' })
  marks(bob).add(HIS, { ...MARK, comment: 'three' })
  await people.settle(ada, bob)
  for (const list of [hers(), his()]) expect(list.map(({ comment }) => comment).sort()).toEqual(['one of ada', 'three', 'two of bob'])
})

it('keeps the color of one and the text of the other when both change one mark', async () => {
  const id = add('Test')
  await member()
  marks(ada).update(HERS, id, { color: 'pink' })
  marks(bob).update(HIS, id, { comment: 'Test\nof bob' })
  await people.settle(ada, bob)
  for (const list of [hers(), his()]) expect(list).toMatchObject([{ color: 'pink', comment: 'Test\nof bob' }])
})

it('takes the later text when both write another one on the same line', async () => {
  const id = add('Test')
  await member()
  const now = Date.now()
  marks(bob).update(HIS, id, { comment: 'bob' }, now + 1000)
  marks(ada).update(HERS, id, { comment: 'ada' }, now + 2000)
  await people.settle(ada, bob)
  for (const list of [hers(), his()]) expect(list).toMatchObject([{ comment: 'ada' }])
})

it('keeps a mark that one changed while the other deleted it', async () => {
  const id = add('Test')
  await member()
  marks(ada).delete(HERS, id)
  marks(bob).update(HIS, id, { comment: 'still needed' })
  await people.settle(ada, bob)
  for (const list of [hers(), his()]) expect(list).toMatchObject([{ comment: 'still needed' }])
})

it('keeps the marks of a member who may only read on their device', async () => {
  add('Test')
  await member('read')
  marks(bob).add(HIS, { ...MARK, comment: 'mine' })
  await people.settle(bob, ada)
  add('second')
  await people.settle(ada, bob)
  expect(his().map(({ comment }) => comment).sort()).toEqual(['Test', 'mine', 'second'])
  expect(hers().map(({ comment }) => comment).sort()).toEqual(['Test', 'second'])
})

it('sends one small update for one changed mark', async () => {
  for (let i = 0; i < 200; i++) add(`comment ${i} ${'x'.repeat(100)}`)
  await member()
  const updates = (): Uint8Array[] => people.server.updates.get(doc)!
  const before = updates().length
  marks(ada).update(HERS, hers()[3].id, { comment: 'short' })
  await people.settle(ada, bob)
  const sent = updates().slice(before)
  expect(sent.reduce((size, update) => size + update.length, 0)).toBeLessThan(1500)
  expect(his().some(({ comment }) => comment === 'short')).toBe(true)
})

it('deletes the marks of a PDF with it', async () => {
  add('Test')
  await member()
  marks(ada).remove(HERS)
  remove(ada, HERS)
  await people.settle(ada, bob)
  expect(his()).toEqual([])
})

const marksFile = (d: PersonDevice, path: string): string => join(d.root, '.pdf-annotations', `${createHash('sha256').update(path).digest('hex')}.json`)
const damage = (d: PersonDevice, path: string): void => writeFileSync(marksFile(d, path), '{')
const notSynced = (d: PersonDevice): { path: string; reason: string }[] => d.engine.libraryStatus().left

it('keeps the marks of the others when the own ones cannot be read, and names the PDF', async () => {
  add('Test')
  await member()
  people.bench.put(ada, 'Uni/Plan.md', 'plan')
  damage(ada, HERS)
  await people.settle(ada, bob)
  expect(his()).toMatchObject([{ comment: 'Test' }])
  expect(text(bob, 'Course/Plan.md')).toBe('plan')
  expect(readFileSync(marksFile(ada, HERS), 'utf8')).toBe('{')
  expect(notSynced(ada)).toMatchObject([{ path: HERS, reason: expect.stringContaining('.pdf-annotations/') as string }])
  expect(notSynced(bob)).toEqual([])
})

it('keeps marks that others add to a PDF whose own marks cannot be read, and brings all back once the damaged file is deleted', async () => {
  add('Test')
  await member()
  damage(ada, HERS)
  await people.settle(ada, bob)
  marks(bob).add(HIS, { ...MARK, comment: 'of bob' })
  await people.settle(ada, bob)
  expect(readFileSync(marksFile(ada, HERS), 'utf8')).toBe('{')
  rmSync(marksFile(ada, HERS))
  await people.settle(ada, bob)
  for (const list of [hers(), his()]) expect(list.map(({ comment }) => comment).sort()).toEqual(['Test', 'of bob'])
  expect(notSynced(ada)).toEqual([])
})

it('goes on where it stopped once the marks can be read again', async () => {
  const changed = add('changed')
  const deleted = add('deleted')
  const own = add('own')
  await member()
  marks(ada).update(HERS, own, { comment: 'own of ada' })
  const whole = readFileSync(marksFile(ada, HERS))
  damage(ada, HERS)
  await people.settle(ada, bob)
  marks(bob).update(HIS, changed, { comment: 'changed by bob' })
  marks(bob).delete(HIS, deleted)
  await people.settle(bob, ada)
  writeFileSync(marksFile(ada, HERS), whole)
  await people.settle(ada, bob)
  for (const list of [hers(), his()]) expect(list.map(({ comment }) => comment).sort()).toEqual(['changed by bob', 'own of ada'])
  marks(ada).delete(HERS, own)
  await people.settle(ada, bob)
  expect(his()).toHaveLength(1)
})

it('keeps the marks of the others when a PDF with unreadable marks is renamed', async () => {
  const to = 'Uni/Renamed.pdf'
  const alone = people.person('ada', 'laptop')
  add('Test')
  await people.settle(ada, alone)
  const before = marks(alone).list(HERS)
  expect(before).toHaveLength(1)
  damage(ada, HERS)
  renameSync(join(ada.root, HERS), join(ada.root, to))
  await people.settle(ada, alone)
  expect(marks(alone).list(to)).toEqual(before)
})

it('keeps the marks of the others when the shared folder is renamed while the own ones cannot be read', async () => {
  add('Test')
  await member()
  damage(ada, HERS)
  renameSync(join(ada.root, 'Uni'), join(ada.root, 'Semester'))
  await people.settle(ada, bob)
  expect(his()).toMatchObject([{ comment: 'Test' }])
  expect(notSynced(ada)).toMatchObject([{ path: 'Semester/Slides.pdf' }])
})
