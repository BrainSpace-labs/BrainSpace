import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'
import { strokeGroup, type StrokeData, type StrokeGroup } from './src/shared/strokeOrder.ts'

const GROUPS = 'virtual:stroke-groups'
const GROUP = 'virtual:stroke-group/'
const NOTICE =
  'Stroke data of hanzi-writer-data 2.0.1, made from fonts by Arphic Technology and licensed under the Arphic Public License (see Third-party licenses in the help). Changed by BrainSpace when the app is built: characters grouped by code point, radical strokes left out.'

function groupedCharacters(folder: string): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const file of readdirSync(folder)) {
    const character = file.replace(/\.json$/, '')
    if (character === file || [...character].length !== 1) continue
    const key = strokeGroup(character)
    groups.set(key, [...(groups.get(key) ?? []), character])
  }
  return groups
}

function readGroup(folder: string, characters: readonly string[]): StrokeGroup {
  const read = (character: string): StrokeData => {
    const { strokes, medians } = JSON.parse(readFileSync(join(folder, `${character}.json`), 'utf8')) as StrokeData
    return { strokes, medians }
  }
  return { notice: NOTICE, characters: Object.fromEntries(characters.map((character) => [character, read(character)])) }
}

export function strokeData(): Plugin {
  const folder = dirname(createRequire(import.meta.url).resolve('hanzi-writer-data/package.json'))
  let groups: Map<string, string[]> | undefined
  const grouped = (): Map<string, string[]> => (groups ??= groupedCharacters(folder))
  return {
    name: 'brainspace-stroke-data',
    resolveId: (id) => (id === GROUPS || id.startsWith(GROUP) ? `\0${id}` : null),
    load(id) {
      if (id === `\0${GROUPS}`) return `export default {${[...grouped().keys()].map((key) => `'${key}': () => import('${GROUP}${key}')`).join(',')}}`
      if (!id.startsWith(`\0${GROUP}`)) return null
      const characters = grouped().get(id.slice(GROUP.length + 1))
      return characters ? `export default JSON.parse('${JSON.stringify(readGroup(folder, characters)).replace(/[\\']/g, '\\$&')}')` : null
    }
  }
}
