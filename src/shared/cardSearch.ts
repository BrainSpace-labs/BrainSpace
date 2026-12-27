import { imageRefs } from './cardHtml'
import { plainText } from './cardTypes'

export interface SearchableCard {
  front: string
  back: string
  tags: string
}

export type SearchFields = readonly [front: string, back: string, tags: string]

const HYPHENS = /&shy;|[\p{Pd}\u00ad]/gu
const PATTERN_SIGNS = /[\\^$.*+?()[\]{}|/]/g
const WORD_START = '(?:^| )'
const WORD_END_OR_SHORT_ENDING = '(?=[^ ]{0,2}(?: |$))'

const wordsOf = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().replace(HYPHENS, '').split(/\s+/).filter(Boolean)

const fieldText = (html: string): string => wordsOf([plainText(html), ...imageRefs(html)].join(' ')).join(' ')

export const searchFields = (card: SearchableCard): SearchFields => [fieldText(card.front), fieldText(card.back), wordsOf(card.tags).join(' ')]

const lettersAllowingSpaces = (text: string): string => [...text].map((letter) => letter.replace(PATTERN_SIGNS, '\\$&')).join(' ?')

function wordFinder(word: string): (field: string) => boolean {
  const writtenApart = new RegExp(`${WORD_START}${lettersAllowingSpaces(word)}${WORD_END_OR_SHORT_ENDING}`, 'u')
  return (field) => field.includes(word) || writtenApart.test(field)
}

export function cardRanker(query: string): (fields: SearchFields) => number | null {
  const words = wordsOf(query)
  const finders = words.map(wordFinder)
  const asWritten = new RegExp(lettersAllowingSpaces(words.join('')), 'u')
  const hasQueryAsWritten = (field: string): boolean => finders.every((has) => has(field)) && asWritten.test(field)

  return (fields) => {
    if (finders.length === 0) return null
    let lastPlace = 0
    for (const has of finders) {
      const place = fields.findIndex(has)
      if (place < 0) return null
      lastPlace = Math.max(lastPlace, place)
    }
    const writtenPlace = fields.findIndex(hasQueryAsWritten)
    return writtenPlace < 0 ? fields.length + lastPlace : writtenPlace
  }
}
