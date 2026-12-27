import { describe, expect, it } from 'vitest'
import { handwritingBoxes, handwritingDir, handwritingFrom, handwritingLang, handwritingLength, handwritingSteps, strokePath } from './handwriting'

describe('handwritingSteps', () => {
  it('fades from tracing 10 times to writing once from memory', () => {
    expect(handwritingSteps('new').map((s) => s.times)).toEqual([10, 6, 4, 2, 1])
    expect(handwritingSteps('new').map((s) => s.help)).toEqual(['trace', 'faint', 'copy', 'peek', 'memory'])
  })

  it('starts at the second step after forgetting, and with the last for a known card', () => {
    expect(handwritingSteps('forgotten').map((s) => s.times)).toEqual([6, 4, 2, 1])
    expect(handwritingSteps('known')).toEqual([{ help: 'memory', times: 1 }])
  })
})

describe('handwritingBoxes', () => {
  const texts = (text: string): string[] => handwritingBoxes(text).map((b) => b.text)

  it('gives each Chinese, Japanese and Korean character a box', () => {
    expect(texts('你好')).toEqual(['你', '好'])
    expect(texts('コーヒー')).toEqual(['コ', 'ー', 'ヒ', 'ー'])
    expect(texts('人々 한국')).toEqual(['人', '々', '한', '국'])
    expect(texts('か\u3099')).toEqual(['が'])
    expect(texts('𠮷')).toEqual(['𠮷'])
  })

  it('keeps a word of a script whose letters join in one wider box', () => {
    expect(handwritingBoxes('ماء')).toEqual([{ text: 'ماء', width: 2 }])
    expect(handwritingBoxes('नमस्ते दुनिया')).toHaveLength(2)
    expect(handwritingBoxes('д')).toEqual([{ text: 'д', width: 1 }])
  })

  it('puts the boxes of Arabic and Hebrew words from right to left', () => {
    expect(handwritingDir('ماء بارد')).toBe('rtl')
    expect(handwritingDir('水')).toBeUndefined()
  })

  it('counts characters without spaces', () => {
    expect(handwritingLength('你 好')).toBe(2)
  })
})

describe('handwritingLang', () => {
  it('knows Japanese by its kana, also those elsewhere on the card', () => {
    expect(handwritingLang('水')).toBe('zh')
    expect(handwritingLang('水', '水 みず water')).toBe('ja')
    expect(handwritingLang('みず')).toBe('ja')
    expect(handwritingLang('물')).toBe('ko')
    expect(handwritingLang('вода')).toBeUndefined()
  })
})

describe('handwritingFrom', () => {
  it('finds the foreign word on either side of the card', () => {
    expect(handwritingFrom(['water', '水 (shuǐ)'])).toBe('水')
    expect(handwritingFrom(['你好', 'hello'])).toBe('你好')
    expect(handwritingFrom(['食べる · to eat', ''])).toBe('食べる')
  })

  it('suggests nothing for Latin letters, phonetic signs and long texts', () => {
    expect(handwritingFrom(['water [ˈwɔːtə]', 'Wasser'])).toBe('')
    expect(handwritingFrom(['水'.repeat(13), 'x'])).toBe('')
  })
})

describe('strokePath', () => {
  it('draws a tap as a dot and passes through the first and last point', () => {
    expect(strokePath([])).toBe('')
    expect(strokePath([[5, 6]])).toBe('M 5 6 h 0.1')
    expect(strokePath([[0, 0], [10, 0], [10, 10]])).toBe('M 0 0 Q 10 0 10 5 L 10 10')
  })
})
