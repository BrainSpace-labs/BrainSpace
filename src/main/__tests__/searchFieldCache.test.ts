import { expect, it } from 'vitest'
import { SearchFieldCache } from '../searchFieldCache'

const card = { front: 'Hund', back: 'dog', tags: 'tiere' }

it('keeps the fields of a card until its text changes', () => {
  const cache = new SearchFieldCache()
  const fields = cache.of(1, card)
  expect(fields).toEqual(['hund', 'dog', 'tiere'])
  expect(cache.of(1, { ...card })).toBe(fields)
  expect(cache.of(1, { ...card, back: 'hound' })).toEqual(['hund', 'hound', 'tiere'])
})

it('forgets only the cards that are gone', () => {
  const cache = new SearchFieldCache()
  const kept = cache.of(1, card)
  cache.of(2, card)
  cache.keepOnly(new Set([1, 3]))
  expect(cache.size).toBe(1)
  expect(cache.of(1, card)).toBe(kept)
})
