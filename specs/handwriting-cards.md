# Handwriting cards

The owner's decisions:

- **Steps:** a new character goes through five steps in one sitting, with less help and fewer repetitions each time
  (10, 6, 4, 2, 1). Later reviews ask it once, from memory. After forgetting it, the steps start again at the second.
- **Checking:** BrainSpace does not check the drawing. The learner compares it with the template and rates it. This needs
  no stroke data, so it works for every script. The app does not notice a wrong stroke.
- **Stroke order:** for Chinese characters the app shows how they are written, from the stroke data of
  `hanzi-writer-data` (9574 simplified and traditional characters, about 12 MB more per download, 30 MB installed). It only shows the
  order; it still does not check it.
- **Where:** the desktop app and the phone app, in one change.

## Goal

A learner of Chinese, Japanese, Korean or another script can practise writing a character or a short word by hand, in
boxes with 3 × 3 guide lines (九宫格).

## Acceptance criteria

- [ ] A card can have the type `handwriting`: `{ type: 'handwriting', question, text }`. `text` is what is written, 1 to
      12 characters. `question` is optional; without it the card's front is asked, or its back when the front contains
      `text`, so that the question does not give the answer away.
- [ ] Each Chinese, Japanese or Korean character gets a box of its own with 3 × 3 guide lines. A word in another script,
      such as Arabic, gets one wide box, because its letters join.
- [ ] The steps are: trace the template (10 times), trace a faint template (6), copy from a model next to the box (4),
      write in an empty box with a **Peek** button (2), write from memory (1).
- [ ] A card that was never answered starts at the first step, one whose last answer was Again at the second, any other
      at the last. The start is worked out from the card's answers; nothing new is stored or synced.
- [ ] With the type enabled, a card that is new or whose last answer was Again is always asked as handwriting, so the
      steps are not missed. Any other review asks it from memory, or as one of the card's other types when it has
      some, chosen at random. The plain card is not asked, because it would replace the writing.
- [ ] For a Chinese character with stroke data, the strokes are played one after the other, in the order and direction
      they are written, before the first tracing. Drawing stops it. In a word the characters follow each other.
- [ ] The template and the model come from the stroke data and number the strokes, each number at the start of its
      stroke. Where no template is shown there are no numbers, nor on the
      small model of a phone, where they would be too small to read.
- [ ] **Show strokes** plays them again in every step but writing from memory, and next to the finished drawing. It is
      not offered without stroke data: other scripts, characters that are missing, and Japanese cards, whose shapes and
      order can differ.
- [ ] With reduced motion set in the system nothing plays by itself, and **Show strokes** adds whole strokes one by one.
- [ ] A card loads only the group of characters it needs, from the app itself, so it works offline.
- [ ] A known card, for example one that got the type later, offers **Practise first**, which starts at the first step.
- [ ] **Next** needs something in every box. The last stroke can be undone, the boxes cleared and a step skipped.
- [ ] After the last repetition the drawing is shown with the template and the learner picks one of the four ratings.
      **Don't know** suggests Again.
- [ ] Mouse, pen and touch work. Drawing does not scroll the page, and a resting palm does not draw once a pen was used.
- [ ] The card editor fills in `text` from the card when a side has a short text in a script other than Latin.
- [ ] The type can be switched off in Settings › Card types and, because that setting is not synced, in the phone's
      settings. It can be set through MCP, and travels in deck files, CSV and sync.
      Versions of the app that do not know it keep it on the card.
- [ ] AI plug-ins are not asked to suggest it: with automatic card types on, every new card would start with 23 drawings.
- [ ] It looks right in both themes and at the width of a phone.
- [ ] `docs/help/card-types.md`, `docs/usage.md`, `docs/mobile.md` and the deck format schema describe it.

## Implementation notes

- `src/shared/handwriting.ts`: the steps, splitting a text into boxes, the language of the template's font, a stroke as an
  SVG path. No DOM.
- `src/shared/cardTypes.ts`: the variant, its checks and the AI guide. `presentationFor` prefers it for a new card.
- `Service.studyItem` adds `handwritingStart` from the card's answers.
- `src/renderer/src/components/Handwriting.tsx` is used by the desktop (`StudyQuestion`) and the phone
  (`mobile/src/ui/Study.tsx`).
- `strokeData.ts` at the root is a Vite plugin for both builds: it groups the package's 9574 files by code point into
  185 modules, each loaded when a card needs it, with a notice of the Arphic Public License and of the regrouping.
- `src/shared/strokeOrder.ts`: from the data to the drawing box: scale, timing of the strokes and places of the
  numbers. No DOM. `src/renderer/src/strokes.ts` loads and remembers them.
- The strokes are played with CSS: a wide line along the middle of each stroke is clipped to its outline.
- Built in rather than a plug-in: a plug-in's card type is not told how well a card is known, and the phone has no
  plug-ins.
- An answer counts for at most a minute in the statistics, also when the steps took longer.

## Out of scope

- Checking strokes, their order and their direction, although the stroke data would allow it for Chinese.
- Stroke order for Japanese and Korean, which `hanzi-writer-data` does not have.
- Printing practice sheets.
- Keeping the drawings.
