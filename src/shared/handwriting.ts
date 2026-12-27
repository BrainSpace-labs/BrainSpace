export type HandwritingHelp = 'trace' | 'faint' | 'copy' | 'peek' | 'memory'

export interface HandwritingStep {
  help: HandwritingHelp
  times: number
}

export type HandwritingStart = 'new' | 'forgotten' | 'known'

export const HANDWRITING_STEPS: readonly HandwritingStep[] = [
  { help: 'trace', times: 10 },
  { help: 'faint', times: 6 },
  { help: 'copy', times: 4 },
  { help: 'peek', times: 2 },
  { help: 'memory', times: 1 }
]

const FIRST_STEP: Record<HandwritingStart, number> = { new: 0, forgotten: 1, known: HANDWRITING_STEPS.length - 1 }

export const handwritingSteps = (start: HandwritingStart): readonly HandwritingStep[] => HANDWRITING_STEPS.slice(FIRST_STEP[start])

export const MAX_HANDWRITING = 12

const OWN_BOX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3001-\u303f\u30fc\uff01-\uff60]/u

const graphemes = (text: string): string[] => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment)

export const handwritingLength = (text: string): number => graphemes(text).filter((g) => g.trim()).length

export interface HandwritingBox {
  text: string
  width: number
}

export function handwritingBoxes(text: string): HandwritingBox[] {
  const boxes: HandwritingBox[] = []
  let word = ''
  const endWord = (): void => {
    if (word) boxes.push({ text: word, width: Math.min(4, Math.max(1, Math.ceil(handwritingLength(word) / 2))) })
    word = ''
  }
  for (const grapheme of graphemes(text.normalize('NFC'))) {
    if (!grapheme.trim()) endWord()
    else if (OWN_BOX.test(grapheme)) {
      endWord()
      boxes.push({ text: grapheme, width: 1 })
    } else word += grapheme
  }
  endWord()
  return boxes
}

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u

export function handwritingLang(text: string, card = ''): string | undefined {
  if (KANA.test(text)) return 'ja'
  if (/\p{Script=Hangul}/u.test(text)) return 'ko'
  if (/\p{Script=Han}/u.test(text)) return KANA.test(card) ? 'ja' : 'zh'
  return undefined
}

export const handwritingDir = (text: string): 'rtl' | undefined => (/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text) ? 'rtl' : undefined)

const FOREIGN_WORD =
  /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])[\p{L}\p{Nl}](?:(?!\p{Script=Latin})[\p{L}\p{M}\p{Nl}])*/u

export function handwritingFrom(sides: readonly string[]): string {
  const words = sides.map((side) => FOREIGN_WORD.exec(side.normalize('NFC'))?.[0] ?? '')
  return words.find((word) => word && handwritingLength(word) <= MAX_HANDWRITING) ?? ''
}

export type HandwritingPoint = readonly [x: number, y: number]
export type HandwritingStroke = readonly HandwritingPoint[]

const round = (n: number): number => Math.round(n * 10) / 10

export function strokePath(points: HandwritingStroke): string {
  if (points.length === 0) return ''
  const at = ([x, y]: HandwritingPoint): string => `${round(x)} ${round(y)}`
  if (points.length === 1) return `M ${at(points[0])} h 0.1`
  const middle = (a: HandwritingPoint, b: HandwritingPoint): HandwritingPoint => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const curves = points.slice(1, -1).map((point, i) => `Q ${at(point)} ${at(middle(point, points[i + 2]))}`)
  return [`M ${at(points[0])}`, ...curves, `L ${at(points[points.length - 1])}`].join(' ')
}
