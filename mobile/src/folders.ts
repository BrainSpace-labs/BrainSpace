import type { Service } from '../../src/main/service'
import type { SqliteDatabase } from '../../src/main/sqlite'
import { relocatePlaces, SYNCED_SETTINGS } from '../../src/main/libraryPlaces'
import { isWithin, movedPath } from '../../src/shared/notes'
import type { PdfAnnotation } from '../../src/shared/pdfs'
import type { SyncLibrary } from '../../src/sync/controller'
import type { LibraryItem } from '../../src/sync/library'

interface FolderRow {
  path: string
  id: string
}

const ROOT = 'phone'
const itemOf = ({ path, id }: FolderRow): LibraryItem => ({ path, kind: 'folder', fileId: id, modified: 0, size: 0 })
const noFiles = (): never => {
  throw new Error('The phone app keeps no notes or files')
}

export class PhoneFolders implements SyncLibrary {
  readonly foldersOnly = true
  readonly read = noFiles
  readonly write = noFiles

  constructor(
    private readonly db: SqliteDatabase,
    private readonly service: Service
  ) {
    db.exec('CREATE TABLE IF NOT EXISTS mobile_folders (path TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE)')
  }

  private rows(): FolderRow[] {
    return this.db.prepare('SELECT path, id FROM mobile_folders ORDER BY path').all() as FolderRow[]
  }

  root(): string {
    return ROOT
  }

  rootId(): string {
    return `${ROOT}\n`
  }

  withFiles(): boolean {
    return false
  }

  cloudApp(): string | null {
    return null
  }

  signature(): string {
    const settings = this.service.settings()
    return JSON.stringify([SYNCED_SETTINGS.map((key) => settings[key]), this.rows()])
  }

  list(): LibraryItem[] {
    return this.rows().map(itemOf)
  }

  item(path: string): LibraryItem | null {
    const row = this.db.prepare('SELECT path, id FROM mobile_folders WHERE path = ?').get(path) as FolderRow | undefined
    return row ? itemOf(row) : null
  }

  nameWorks(): boolean {
    return true
  }

  makeFolder(path: string): LibraryItem {
    const names = path.split('/')
    const add = this.db.prepare('INSERT OR IGNORE INTO mobile_folders (path, id) VALUES (?, ?)')
    names.forEach((_, i) => add.run(names.slice(0, i + 1).join('/'), crypto.randomUUID()))
    return this.item(path)!
  }

  move(from: string, to: string): void {
    if (this.item(to)) throw new Error(`There is already a folder ${to}`)
    const rename = this.db.prepare('UPDATE mobile_folders SET path = ? WHERE id = ?')
    this.db.transaction(() => {
      for (const { path, id } of this.rows()) if (isWithin(path, from)) rename.run(movedPath(path, from, to), id)
    })()
  }

  trash(path: string): Promise<void> {
    const remove = this.db.prepare('DELETE FROM mobile_folders WHERE id = ?')
    this.db.transaction(() => {
      for (const row of this.rows()) if (isWithin(row.path, path)) remove.run(row.id)
    })()
    return Promise.resolve()
  }

  holdsMore(): boolean {
    return false
  }

  relocate(from: string, to: string): void {
    relocatePlaces(this.service, from, to)
  }

  settings(): Record<string, unknown> {
    return this.service.settings()
  }

  setSetting(key: string, value: unknown): void {
    this.service.setSetting(key, value)
  }

  annotations(): Map<string, PdfAnnotation[]> {
    return new Map()
  }

  setAnnotations(): void {}
}
