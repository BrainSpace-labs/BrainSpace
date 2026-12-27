import { EraserIcon, EyeIcon, PlayIcon, Undo2Icon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent } from 'react'
import {
  HANDWRITING_STEPS,
  handwritingBoxes,
  handwritingDir,
  handwritingSteps,
  strokePath,
  type HandwritingBox,
  type HandwritingHelp,
  type HandwritingPoint,
  type HandwritingStart,
  type HandwritingStroke
} from '../../../shared/handwriting'
import { STROKE_TRANSFORM, medianPath, numberPlaces, playedStrokes, strokeTime, type StrokeData } from '../../../shared/strokeOrder'
import styles from '../css/Handwriting.module.css'
import { HintButton } from './HintButton'
import { Button } from './shadcn/button'
import { prefersReducedMotion } from '../motion'
import { useStrokes } from '../strokes'
import { useCheck } from './useCheck'

type Drawing = readonly HandwritingStroke[]
type Template = 'clear' | 'faint' | null

const TASKS: Record<HandwritingHelp, string> = {
  trace: 'Trace the template',
  faint: 'Trace the faint template',
  copy: 'Copy the model into the empty box',
  peek: 'Write it, and peek if you are stuck',
  memory: 'Write it from memory'
}

const TEMPLATES: Record<HandwritingHelp, Template> = { trace: 'clear', faint: 'faint', copy: null, peek: null, memory: null }

const BEFORE_FIRST_MS = 500
const BETWEEN_MS = 200
const AFTER_LAST_MS = 1000

const SIZE = 100
const GLYPH = 84
const LETTER = 0.62

const sizeOf = (boxes: readonly HandwritingBox[]): string => (boxes.length === 1 ? styles.large : boxes.length === 2 ? styles.medium : styles.small)

const ratioOf = (box: HandwritingBox): CSSProperties => ({ '--ratio': box.width }) as CSSProperties

function Grid({ width }: { width: number }) {
  const thirds = [SIZE / 3, (SIZE * 2) / 3]
  return (
    <g className={styles.grid}>
      {thirds.map((y) => (
        <line key={`h${y}`} x1={0} x2={width} y1={y} y2={y} />
      ))}
      {width === SIZE && thirds.map((x) => <line key={`v${x}`} x1={x} x2={x} y1={0} y2={SIZE} />)}
    </g>
  )
}

const StrokeGlyph = ({ order, className }: { order: StrokeData; className: string }) => (
  <g className={className} transform={STROKE_TRANSFORM}>
    {order.strokes.map((stroke, i) => (
      <path key={i} d={stroke} />
    ))}
  </g>
)

const StrokeNumbers = ({ order }: { order: StrokeData }) => (
  <g className={styles.numbers}>
    {numberPlaces(order.medians).map(([x, y], i) => (
      <text key={i} x={x} y={y} textAnchor="middle" dominantBaseline="central">
        {i + 1}
      </text>
    ))}
  </g>
)

function PlayedStrokes({ order, count }: { order: StrokeData; count: number }) {
  const clip = `stroke${useId().replace(/\W/g, '')}`
  if (count === 0) return null
  const median = order.medians[count - 1]
  return (
    <g className={styles.played} transform={STROKE_TRANSFORM}>
      {order.strokes.slice(0, count - 1).map((stroke, i) => (
        <path key={i} d={stroke} />
      ))}
      <clipPath id={clip}>
        <path d={order.strokes[count - 1]} />
      </clipPath>
      <path
        key={count}
        className={styles.writing}
        d={medianPath(median)}
        pathLength={1}
        clipPath={`url(#${clip})`}
        style={{ animationDuration: `${strokeTime(median)}ms` }}
      />
    </g>
  )
}

function Glyph({ box, order, className }: { box: HandwritingBox; order: StrokeData | null | undefined; className: string }) {
  if (order === undefined) return null
  if (order) return <StrokeGlyph order={order} className={className} />
  const width = box.width * SIZE
  const letters = [...box.text].length
  const single = letters === 1
  const size = single ? GLYPH : Math.min(GLYPH, (width * 0.9) / (letters * LETTER))
  return (
    <text
      className={`${styles.glyph} ${single ? styles.square : ''} ${className}`}
      x={width / 2}
      y={SIZE / 2}
      fontSize={size}
      textAnchor="middle"
      dominantBaseline={single ? undefined : 'central'}
    >
      {box.text}
    </text>
  )
}

const Ink = ({ drawing }: { drawing: Drawing }) => (
  <g className={styles.ink}>
    {drawing.map((stroke, i) => (
      <path key={i} d={strokePath(stroke)} />
    ))}
  </g>
)

export function HandwritingModel({ text, lang, played = null }: { text: string; lang?: string; played?: number | null }) {
  const boxes = handwritingBoxes(text)
  const orders = useStrokes(boxes.map((box) => box.text), lang)
  const counts = playedStrokes(orders.map((order) => order?.strokes.length ?? 0), played)
  return (
    <div className={`${styles.boxes} ${styles.modelBoxes} ${sizeOf(boxes)}`} lang={lang} dir={handwritingDir(text)} role="img" aria-label={text}>
      {boxes.map((box, i) => (
        <svg key={i} className={styles.box} style={ratioOf(box)} viewBox={`0 0 ${box.width * SIZE} ${SIZE}`} aria-hidden="true">
          <Grid width={box.width * SIZE} />
          <Glyph box={box} order={orders[i]} className={played === null ? styles.model : styles.faint} />
          {orders[i] && <PlayedStrokes order={orders[i]} count={counts[i]} />}
          {orders[i] && <StrokeNumbers order={orders[i]} />}
        </svg>
      ))}
    </div>
  )
}

interface PenState {
  used: boolean
  drawing: number | null
}

function DrawingBox({
  box,
  order,
  played,
  label,
  template,
  drawing,
  disabled,
  pen,
  onStart,
  onStroke
}: {
  box: HandwritingBox
  order: StrokeData | null | undefined
  played: number
  label: string
  template: Template
  drawing: Drawing
  disabled: boolean
  pen: MutableRefObject<PenState>
  onStart: () => void
  onStroke: (stroke: HandwritingStroke) => void
}) {
  const width = box.width * SIZE
  const points = useRef<HandwritingPoint[] | null>(null)
  const [current, setCurrent] = useState<HandwritingStroke | null>(null)

  const pointsOf = (e: PointerEvent<SVGSVGElement>): HandwritingPoint[] => {
    const area = e.currentTarget.getBoundingClientRect()
    const between = e.nativeEvent.getCoalescedEvents?.() ?? []
    return (between.length ? between : [e.nativeEvent]).map((p) => [
      ((p.clientX - area.left) / (area.width || 1)) * width,
      ((p.clientY - area.top) / (area.height || 1)) * SIZE
    ])
  }
  const start = (e: PointerEvent<SVGSVGElement>): void => {
    if (e.pointerType === 'pen') pen.current.used = true
    if (disabled || pen.current.drawing !== null || e.button !== 0 || (e.pointerType === 'touch' && pen.current.used)) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    pen.current.drawing = e.pointerId
    points.current = pointsOf(e).slice(-1)
    setCurrent(points.current)
    onStart()
  }
  const move = (e: PointerEvent<SVGSVGElement>): void => {
    if (!points.current || pen.current.drawing !== e.pointerId) return
    points.current = [...points.current, ...pointsOf(e)]
    setCurrent(points.current)
  }
  const end = (e: PointerEvent<SVGSVGElement>, keep: boolean): void => {
    if (!points.current || pen.current.drawing !== e.pointerId) return
    const stroke = points.current
    points.current = null
    pen.current.drawing = null
    setCurrent(null)
    if (keep) onStroke(stroke)
  }

  return (
    <svg
      className={`${styles.box} ${disabled ? '' : styles.drawable}`}
      style={ratioOf(box)}
      viewBox={`0 0 ${width} ${SIZE}`}
      role="img"
      aria-label={label}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
    >
      <Grid width={width} />
      {template && <Glyph box={box} order={order} className={template === 'clear' ? styles.clear : styles.faint} />}
      {order && <PlayedStrokes order={order} count={played} />}
      {order && template && !disabled && <StrokeNumbers order={order} />}
      <Ink drawing={current ? [...drawing, current] : drawing} />
    </svg>
  )
}

function DoneRepetitions({ boxes, done }: { boxes: readonly HandwritingBox[]; done: readonly (readonly Drawing[])[] }) {
  return (
    <div className={styles.done} aria-hidden="true">
      {done.map((drawings, i) => (
        <span key={i} className={styles.doneWord}>
          {drawings.map((drawing, at) => (
            <svg key={at} className={styles.doneBox} style={ratioOf(boxes[at])} viewBox={`0 0 ${boxes[at].width * SIZE} ${SIZE}`}>
              <Ink drawing={drawing} />
            </svg>
          ))}
        </span>
      ))}
    </div>
  )
}

export function Handwriting({
  text,
  lang,
  start,
  checked,
  onDone,
  checkRef
}: {
  text: string
  lang?: string
  start: HandwritingStart
  checked: boolean
  onDone: (written: boolean) => void
  checkRef?: MutableRefObject<(() => void) | null>
}) {
  const boxes = handwritingBoxes(text)
  const blank = (): Drawing[] => boxes.map(() => [])
  const [from, setFrom] = useState(start)
  const [at, setAt] = useState(0)
  const [done, setDone] = useState<readonly (readonly Drawing[])[]>([])
  const [drawings, setDrawings] = useState<readonly Drawing[]>(blank)
  const [order, setOrder] = useState<readonly number[]>([])
  const [peeking, setPeeking] = useState(false)
  const [played, setPlayed] = useState<number | null>(() => (start === 'new' && !prefersReducedMotion() ? 0 : null))
  const ownRef = useRef<(() => void) | null>(null)
  const pen = useRef<PenState>({ used: false, drawing: null })

  const steps = handwritingSteps(from)
  const step = steps[at]
  const last = at === steps.length - 1 && done.length === step.times - 1
  const written = drawings.every((drawing) => drawing.length > 0)
  const started = order.length > 0

  const orders = useStrokes(boxes.map((box) => box.text), lang)
  const orderKnown = orders.some((known) => known)
  const times = orders.flatMap((known) => known?.medians.map(strokeTime) ?? [])
  const moreToPlay = played !== null && played < times.length
  const pause = played === 0 ? BEFORE_FIRST_MS : (times[(played ?? 0) - 1] ?? 0) + (moreToPlay ? BETWEEN_MS : AFTER_LAST_MS)
  const playing = played !== null && orders.every((known) => known !== undefined)
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => setPlayed(moreToPlay ? played + 1 : null), pause)
    return () => clearTimeout(timer)
  }, [playing, played, moreToPlay, pause])

  const clear = (): void => {
    setDrawings(blank())
    setOrder([])
    setPeeking(false)
    setPlayed(null)
  }
  const goTo = (next: number): void => {
    setAt(next)
    setDone([])
    clear()
  }
  const next = (): void => {
    if (last) return onDone(true)
    if (done.length + 1 === step.times) return goTo(at + 1)
    setDone([...done, drawings])
    clear()
  }
  const addStroke = (box: number, stroke: HandwritingStroke): void => {
    setDrawings((all) => all.map((drawing, i) => (i === box ? [...drawing, stroke] : drawing)))
    setOrder((boxesDrawn) => [...boxesDrawn, box])
  }
  const undoStroke = (): void => {
    const box = order.at(-1)
    setDrawings((all) => all.map((drawing, i) => (i === box ? drawing.slice(0, -1) : drawing)))
    setOrder(order.slice(0, -1))
  }
  const practise = (): void => {
    setFrom('new')
    goTo(0)
    if (!prefersReducedMotion()) setPlayed(0)
  }
  useCheck(checkRef ?? ownRef, checked, written, next)

  const template: Template = checked || peeking ? 'faint' : TEMPLATES[step.help]
  const withModel = checked || step.help === 'copy'
  const playedHere = playedStrokes(orders.map((known) => known?.strokes.length ?? 0), withModel ? null : played)
  const showStrokes = orderKnown && (
    <Button variant="ghost" aria-pressed={played !== null} onClick={() => setPlayed(played === null ? 0 : null)}>
      <PlayIcon size={18} /> Show strokes
    </Button>
  )
  return (
    <div className={styles.handwriting} lang={lang}>
      {!checked && (
        <div className={styles.task} role="status">
          <span>{orderKnown && played !== null ? 'Watch how it is written' : TASKS[step.help]}</span>
          {steps.length > 1 && (
            <span className={styles.count}>
              Step {HANDWRITING_STEPS.indexOf(step) + 1} of {HANDWRITING_STEPS.length} · {done.length + 1} of {step.times}
            </span>
          )}
        </div>
      )}
      <div className={styles.sheet}>
        {withModel && <HandwritingModel text={text} lang={lang} played={played} />}
        {(!checked || started) && (
          <div className={`${styles.boxes} ${sizeOf(boxes)}`} dir={handwritingDir(text)}>
            {boxes.map((box, i) => (
              <DrawingBox
                key={i}
                box={box}
                order={orders[i]}
                played={playedHere[i]}
                label={`Drawing box ${i + 1} of ${boxes.length}`}
                template={template}
                drawing={drawings[i]}
                disabled={checked}
                pen={pen}
                onStart={() => {
                  setPeeking(false)
                  setPlayed(null)
                }}
                onStroke={(stroke) => addStroke(i, stroke)}
              />
            ))}
          </div>
        )}
      </div>
      {checked && showStrokes}
      {!checked && (
        <>
          <div className={styles.tools}>
            <HintButton variant="ghost" size="icon" label="Undo last stroke" disabled={!started} onClick={undoStroke}>
              <Undo2Icon size={18} />
            </HintButton>
            <HintButton variant="ghost" size="icon" label="Clear" disabled={!started} onClick={clear}>
              <EraserIcon size={18} />
            </HintButton>
            {step.help !== 'memory' && showStrokes}
            {step.help === 'peek' && (
              <Button variant="ghost" aria-pressed={peeking} onClick={() => setPeeking(!peeking)}>
                <EyeIcon size={18} /> Peek
              </Button>
            )}
            {step.help === 'memory' ? (
              steps.length === 1 && (
                <Button variant="ghost" onClick={practise}>
                  Practise first
                </Button>
              )
            ) : (
              <Button variant="ghost" onClick={() => goTo(at + 1)}>
                Skip step
              </Button>
            )}
          </div>
          {step.help === 'memory' && !started ? (
            <Button variant="outline" className={styles.next} onClick={() => onDone(false)}>
              Don’t know
            </Button>
          ) : (
            <Button className={styles.next} disabled={!written} onClick={next}>
              {last ? 'Compare' : 'Next'} {checkRef && <kbd>↵</kbd>}
            </Button>
          )}
          {done.length > 0 && <DoneRepetitions boxes={boxes} done={done} />}
        </>
      )}
    </div>
  )
}
