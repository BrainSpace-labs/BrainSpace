import { parseSearch } from './bookmarks'
import { cardRanker, searchFields } from './cardSearch'

export interface CardFaces {
  front: string
  back: string
}

export const typedField = (text: string): string =>
  text.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;')

export function searchHidesNewCard(query: string, card: CardFaces): boolean {
  const { text, bookmarkedOnly } = parseSearch(query)
  return bookmarkedOnly || (text !== '' && cardRanker(text)(searchFields({ ...card, tags: '' })) === null)
}
