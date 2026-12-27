import { describe, expect, it } from 'vitest'
import { cardRanker, searchFields, type SearchableCard } from './cardSearch'

const rank = (query: string, card: Partial<SearchableCard>): number | null =>
  cardRanker(query)(searchFields({ front: '', back: '', tags: '', ...card }))
const finds = (query: string, front: string): boolean => rank(query, { front }) !== null

describe('which cards a search finds', () => {
  it('needs each word, in any order and in any field', () => {
    expect(finds('training neural network', 'Neural networks: training')).toBe(true)
    expect(rank('hund animal a1', { front: 'Hund', back: 'dog (animal)', tags: 'a1' })).not.toBeNull()
    expect(finds('training neural pasta', 'Neural networks: training')).toBe(false)
  })

  it('finds a word inside another one', () => {
    expect(finds('work', 'Neural networks')).toBe(true)
    expect(finds('n', 'Neural networks')).toBe(true)
  })

  it.each([
    ['computervision', 'Computer Vision'],
    ['computervision', 'Computer-Vision'],
    ['computer vision', 'ComputerVision'],
    ['computer vision', 'Computer-Vision'],
    ['Computer-Vision', 'computervision'],
    ['Computer-Vision', 'Computer Vision'],
    ['x-ray', 'X-rays'],
    ['x-ray', 'X rays'],
    ['neuralnetwork', 'Neural networks'],
    ['neuronalesnetz', 'Neuronales Netze'],
    ['1914-1918', 'The war of 1914–1918'],
    ['mitochondria', 'Mito&shy;chondria']
  ])('ignores spaces and hyphens: %s finds %s', (query, front) => {
    expect(finds(query, front)).toBe(true)
  })

  it('does not put a word together from pieces of others', () => {
    expect(finds('heart', 'the artery')).toBe(false)
    expect(finds('arena', 'are natural')).toBe(false)
    expect(finds('forget', 'for getting')).toBe(false)
  })

  it('ignores capitals beyond ASCII and how a letter is encoded, but keeps accents apart', () => {
    expect(finds('ähnlichkeit', 'ÄHNLICHKEIT')).toBe(true)
    expect(finds('École', 'éCOLE')).toBe(true)
    expect(finds('u\u0308bung', 'Übung')).toBe(true)
    expect(finds('schon', 'schön')).toBe(false)
  })

  it('reads the text of a card, not its markup', () => {
    expect(finds('strong', '<strong>Bold</strong>')).toBe(false)
    expect(finds('computer vision', '<p>Compu<b>ter</b></p><p>Vision</p>')).toBe(true)
    expect(finds('a < b', 'a &lt; b')).toBe(true)
    expect(finds('one two', 'one&nbsp;two')).toBe(true)
  })

  it('finds an image by its file name', () => {
    expect(finds('heart-valve.png', '<img src="heart-valve.png" alt="">')).toBe(true)
  })

  it('takes signs as they are', () => {
    expect(finds('c++', 'C++ templates')).toBe(true)
    expect(finds('c++', 'C templates')).toBe(false)
    expect(finds('100%', '100 cards')).toBe(false)
    expect(finds('\\(x_1\\)', 'The value \\(x_1\\)')).toBe(true)
    expect(finds('(a|b)*', 'ab')).toBe(false)
  })

  it('finds nothing for hyphens alone', () => {
    expect(finds('-', 'x-ray')).toBe(false)
    expect(finds('x - ray', 'x-ray')).toBe(true)
  })
})

describe('the order of the cards found', () => {
  const order = (query: string, cards: Partial<SearchableCard>[]): Partial<SearchableCard>[] =>
    [...cards].sort((a, b) => rank(query, a)! - rank(query, b)!)

  it('puts the query as written before scattered words, and front before back before tags', () => {
    const best = [
      { front: 'What is a neural network?' },
      { back: 'a neural network' },
      { tags: 'neural-network' },
      { front: 'A network that is neural' },
      { front: 'Network', back: 'neural' },
      { front: 'Network', tags: 'neural' }
    ]
    expect(order('neural network', [...best].reverse())).toEqual(best)
  })

  it('takes a query written together or with a hyphen as written', () => {
    const together = rank('computer vision', { front: 'Computer Vision' })
    expect(rank('computer vision', { front: 'Computer-Vision' })).toBe(together)
    expect(rank('computervision', { front: 'Computer Vision' })).toBe(together)
  })
})
