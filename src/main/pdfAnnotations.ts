import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { allNotes, isWithin, movedPath } from '../shared/notes'
import {
  isPdfPath,
  pdfName,
  relinkPdfRefs,
  type PdfAnnotation,
  type PdfAnnotationInput,
  type PdfAnnotationPatch,
  type PdfFile,
  type PdfMatch
} from '../shared/pdfs'
import type { Notes } from './notes'

const META_DIR = '.pdf-annotations'
const MAX_FILE_NAME = 255

export type PdfAnnotationBackup = { path: string; annotations: PdfAnnotation[] }[]

/** A name the same on disks that ignore letter case, and short for any path (#204); the path is kept inside. */
function metaFile(path: string): string {
  return createHash('sha256').update(path, 'utf8').digest('hex') + '.json'
}

/** The name annotations were stored under before #204, read so they are not lost. */
function legacyMetaFile(path: string): string {
  return Buffer.from(path, 'utf8').toString('base64url') + '.json'
}

interface Stored {
  path: string
  annotations: PdfAnnotation[]
}

export class UnreadableMarks extends Error {
  constructor(readonly file: string) {
    super(`The annotations of this PDF cannot be read, so they cannot be shown or changed. Restore or delete the damaged file ${file} in your notes folder`)
  }
}

const isMark = (mark: unknown): mark is PdfAnnotation => typeof (mark as Partial<PdfAnnotation> | null)?.id === 'string'

function parseStored(text: string, legacyPath: string | null): Stored | null {
  const parsed = JSON.parse(text) as unknown
  const { path, annotations } = (Array.isArray(parsed) ? { path: legacyPath, annotations: parsed as unknown } : (parsed ?? {})) as Partial<Stored>
  return typeof path === 'string' && Array.isArray(annotations) && annotations.every(isMark) ? { path, annotations } : null
}

function readStored(file: string, legacyPath: string | null): Stored | null {
  let stored: Stored | null
  try {
    stored = parseStored(readFileSync(file, 'utf8'), legacyPath)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    stored = null
  }
  if (!stored) throw new UnreadableMarks(`${META_DIR}/${basename(file)}`)
  return stored
}

const legacyPathOf = (file: string): string | null => {
  if (!file.endsWith('.json')) return null
  const path = Buffer.from(file.slice(0, -'.json'.length), 'base64url').toString('utf8')
  return legacyMetaFile(path) === file ? path : null
}

/**
 * Annotations and search for PDFs living inside the unified Notes / Spaces workspace (`Notes`).
 * Stored in a hidden `.pdf-annotations/` folder so `Notes.tree()` and `Notes.files()` stay clean.
 */
export class PdfAnnotations {
  constructor(private readonly notes: Notes) {}

  private get folder(): string {
    return join(this.notes.root, META_DIR)
  }

  private metaPaths(pdfPath: string): { current: string; legacy: string | null } {
    this.notes.absolute(pdfPath)
    const legacy = legacyMetaFile(pdfPath)
    return { current: join(this.folder, metaFile(pdfPath)), legacy: legacy.length <= MAX_FILE_NAME ? join(this.folder, legacy) : null }
  }

  listPdfs(folder = ''): PdfFile[] {
    return this.notes
      .files(folder)
      .filter((f) => isPdfPath(f.path))
      .map((f): PdfFile => ({ kind: 'pdf', path: f.path, name: pdfName(f.name) }))
  }

  list(pdfPath: string): PdfAnnotation[] {
    const { current, legacy } = this.metaPaths(pdfPath)
    const stored = readStored(current, null) ?? (legacy === null ? null : readStored(legacy, pdfPath))
    return stored?.annotations ?? []
  }

  private unreadableFile(pdfPath: string): string | null {
    try {
      this.list(pdfPath)
      return null
    } catch (e) {
      return e instanceof UnreadableMarks ? e.file : null
    }
  }

  private listReadable(pdfPath: string): PdfAnnotation[] {
    return this.unreadableFile(pdfPath) === null ? this.list(pdfPath) : []
  }

  private save(pdfPath: string, annotations: PdfAnnotation[]): void {
    const { current, legacy } = this.metaPaths(pdfPath)
    if (annotations.length === 0) {
      rmSync(current, { force: true })
    } else {
      // whole or not at all: the file under the old name is the only copy until the new one is there
      mkdirSync(this.folder, { recursive: true })
      const partial = `${current}.${randomUUID()}.tmp`
      try {
        writeFileSync(partial, JSON.stringify({ path: pdfPath, annotations } satisfies Stored, null, 2), 'utf8')
        renameSync(partial, current)
      } catch (e) {
        rmSync(partial, { force: true })
        throw e
      }
    }
    if (legacy) rmSync(legacy, { force: true })
  }

  /** The PDFs that have annotations stored. */
  private stored(): string[] {
    if (!existsSync(this.folder)) return []
    return readdirSync(this.folder).flatMap((file) => {
      try {
        return readStored(join(this.folder, file), legacyPathOf(file))?.path ?? []
      } catch {
        return []
      }
    })
  }

  all(onUnreadable: (path: string, file: string) => void = () => {}, known: Iterable<string> = []): Map<string, PdfAnnotation[]> {
    const marks = new Map<string, PdfAnnotation[]>()
    for (const path of new Set([...this.stored(), ...known])) {
      try {
        const list = this.list(path)
        if (list.length) marks.set(path, list)
      } catch (e) {
        if (e instanceof UnreadableMarks) onUnreadable(path, e.file)
      }
    }
    return marks
  }

  carryUnreadable(before: PdfFile[], from: string, to: string): void {
    for (const { path } of before) {
      if (!isWithin(path, from) || this.unreadableFile(path) === null) continue
      const next = this.metaPaths(movedPath(path, from, to))
      const files = this.metaPaths(path)
      const [file, target] = existsSync(files.current) ? [files.current, next.current] : [files.legacy, next.legacy ?? next.current]
      if (file && !existsSync(target)) renameSync(file, target)
    }
  }

  add(pdfPath: string, input: PdfAnnotationInput, now = Date.now()): PdfAnnotation {
    if (!existsSync(this.notes.absolute(pdfPath))) throw new Error('This PDF was moved or deleted')
    const annotation: PdfAnnotation = {
      id: randomUUID(),
      page: Math.max(1, Math.floor(input.page)),
      kind: input.kind,
      color: input.color,
      rects: input.rects,
      quote: input.quote,
      comment: input.comment,
      createdAt: now,
      updatedAt: now
    }
    const list = this.list(pdfPath)
    list.push(annotation)
    this.save(pdfPath, list)
    return annotation
  }

  update(pdfPath: string, id: string, patch: PdfAnnotationPatch, now = Date.now()): PdfAnnotation {
    const list = this.list(pdfPath)
    const index = list.findIndex((a) => a.id === id)
    if (index < 0) throw new Error('Annotation not found')
    const next: PdfAnnotation = { ...list[index], ...patch, updatedAt: now }
    list[index] = next
    this.save(pdfPath, list)
    return next
  }

  delete(pdfPath: string, id: string): void {
    const list = this.list(pdfPath)
    const next = list.filter((a) => a.id !== id)
    if (next.length !== list.length) this.save(pdfPath, next)
  }

  restoreAnnotation(pdfPath: string, annotation: PdfAnnotation): void {
    if (!existsSync(this.notes.absolute(pdfPath))) throw new Error('This PDF was moved or deleted')
    const list = this.list(pdfPath)
    if (!list.some((a) => a.id === annotation.id)) this.save(pdfPath, [...list, annotation])
  }

  /** Moves annotation metadata and updates `[[pdf:...]]` links in notes after a PDF or folder moves/renames. */
  relocate(before: PdfFile[], from: string, to: string): void {
    if (from === to) return
    const affected = before.filter((pdf) => isWithin(pdf.path, from))
    if (affected.length === 0) return
    this.carryUnreadable(affected, from, to)
    for (const pdf of affected) {
      const annotations = this.listReadable(pdf.path)
      if (!annotations.length) continue
      this.save(movedPath(pdf.path, from, to), annotations)
      this.save(pdf.path, [])
    }
    for (const note of allNotes(this.notes.tree())) {
      const text = this.notes.read(note.path)
      const next = relinkPdfRefs(text, before, (path) => movedPath(path, from, to))
      if (next !== text) this.notes.write(note.path, next)
    }
  }

  /** Removes the annotations of a deleted PDF or folder and returns them, so `restore` can put them back. */
  remove(path: string): PdfAnnotationBackup {
    const removed = this.stored().filter((pdfPath) => isWithin(pdfPath, path)).map((pdfPath) => ({ path: pdfPath, annotations: this.listReadable(pdfPath) }))
    for (const pdf of removed) this.save(pdf.path, [])
    return removed
  }

  restore(backup: PdfAnnotationBackup): void {
    for (const pdf of backup) this.save(pdf.path, pdf.annotations)
  }

  search(query: string, limit = 30, folder = ''): PdfMatch[] {
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    const files = this.listPdfs(folder)
    const byName = files.filter((f) => f.name.toLowerCase().includes(needle))
    const matches: PdfMatch[] = byName.map((f) => ({
      path: f.path,
      name: f.name,
      page: null,
      annotationId: null,
      snippet: ''
    }))
    for (const file of files) {
      if (matches.length >= limit) break
      for (const ann of this.listReadable(file.path)) {
        if (matches.length >= limit) break
        const text = `${ann.comment} ${ann.quote}`.trim()
        if (!text.toLowerCase().includes(needle)) continue
        const snippet = (ann.comment.trim() || ann.quote.trim()).slice(0, 140)
        matches.push({
          path: file.path,
          name: file.name,
          page: ann.page,
          annotationId: ann.id,
          snippet: `p. ${ann.page} · ${snippet}`
        })
      }
    }
    return matches.slice(0, limit)
  }
}
