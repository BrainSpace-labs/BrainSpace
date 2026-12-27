# Card types

Besides its front and back, a card can be asked in other ways: as multiple choice, true or false, matching,
cloze, ordering, typed answer, reversed or handwriting. Meeting the same knowledge in different forms makes it stick better
than learning one wording. The types belong to the card: it keeps one schedule, and the deck does not grow.

## The types

| Type | What you do |
| --- | --- |
| **Multiple choice** | Pick the right options. Several can be right: then each option has a box to tick. |
| **True or false** | Decide whether a statement is right. |
| **Matching** | Connect each item on the left with its partner on the right. |
| **Cloze** | Fill in the gaps of a sentence. |
| **Ordering** | Put steps into the right order. A step may come more than once. |
| **Typed answer** | Type a short answer: a term, a name, a number. |
| **Reversed** | The back is asked, and you recall the front, for example for vocabulary in both directions. |
| **Handwriting** | Write a character or a short word by hand, for example in Chinese. See [Handwriting](help:card-types#handwriting). |

Plain front and back stays best for explanations and long answers. Give a card only the types that fit it.

## Adding card types

- **While adding cards:** in **Add cards**, switch to **Advanced**. Under **Card types**, pick a type to fill
  in, or let AI suggest some with the large button at the bottom. Suggestions are shown one by one: keep or
  discard each. **Add card** also saves the type you are filling in; one left blank is dropped. If something is
  missing in it, nothing is saved yet and the form says what. **Save types** and **Save** in the card editor do the
  same. Suggestions you have not kept are not saved.
- **Automatically:** with an AI plug-in installed (see [Plug-ins](help:plugins)) and **Automatically add other
  card types** switched on in Add cards (or under **New cards** in Settings › Card types), AI adds types to each
  card you add. The card is saved at once; the
  types follow and can be looked at and changed afterwards.
- **For an existing card:** open it, click **Edit**, and open **Card types** below its fields.
- **With an AI assistant:** AI plug-ins and assistants connected through MCP can add types to
  many cards at once. See [Working with AI](help:ai).

Pasting a list into an option, step or pair fills in several at once.

AI here is a plug-in's: the card is sent to the AI service the plug-in uses. Its description in the plug-in manager says which.

## Studying with card types

While studying, BrainSpace picks at random how a card is asked: as the plain card or as one of its types. A
small icon at the bottom left of the card shows the type.

1. Answer the question, then click **Check** or press [[↵]]. In a cloze, [[↵]] goes to the next empty gap, and
   checks once every gap is filled in.
   If you don't know the answer, leave the question empty and click **Don't know**: it counts as not right. An
   ordering card has **Don't know** next to **Check**.
2. BrainSpace shows what was right and the card's back, and suggests a rating: right → **Good**, partly right
   → **Hard**, wrong → **Again**.
3. Click **Rate … · Next** or press [[↵]]. **Other rating** shows all four buttons, and [[1]] to [[4]] still
   work.

![A multiple-choice card after checking: the two right options are ticked and shown in green, a line says Right, the back of the card follows, and the button Rate Good · Next is at the bottom.](screenshots/card-types.webp)

**Typed answers** that match apart from case, accents or a typo count as right. Otherwise AI judges what you
meant, when **AI checks typed answers** is on, and explains briefly. A spinner shows while it checks.

In a card's view (click a card in the list), its types appear as buttons. Each shows that type with its
solution, and **Try it** lets you answer it. The card list shows a card's types as icons under
its question, next to its tags.

![A cell biology card with Multiple choice and Matching variants. Matching shows four organelles paired with their functions and a Try it button.](screenshots/card-types-view.webp)

## Handwriting

For learning to write Chinese, Japanese, Korean or another script. You draw with a pen, a finger or the mouse, in boxes
with 3 × 3 guide lines, one box for each character. A word in a script whose letters join, such as Arabic, gets one wide
box.

A new card takes you through five steps in one sitting, with less help each time:

| Step | How often | What you do |
| --- | --- | --- |
| 1 | 10 times | Trace the template |
| 2 | 6 times | Trace a faint template |
| 3 | 4 times | Copy the model next to the box |
| 4 | 2 times | Write in an empty box. **Peek** shows the template until your next stroke |
| 5 | once | Write from memory |

**Next** or [[↵]] goes on once every box has something in it. **Skip step** goes to the next step. If you end the
session in the middle, the card stays new and starts from the beginning next time.

For a Chinese character, BrainSpace first plays how it is written, stroke by stroke. Start drawing whenever you like: that
stops it. The numbers on the template are the order of the strokes, and each one stands where its stroke begins (the small model on a phone has none). **Show
strokes** plays them again, also next to your finished drawing. The order is there for 9574 simplified and traditional
characters; Japanese cards and other scripts have the template only.

Most characters follow the same few rules:

| Rule | Example |
| --- | --- |
| Top before bottom | 三 |
| Left before right | 你 |
| Horizontal before vertical, where they cross | 十 |
| Left-falling before right-falling | 八 |
| Middle before the two sides | 小 |
| Outside before inside, and the closing line last | 国 |

After the last one, your writing is shown on top of the template, and you rate yourself. BrainSpace does not check the
drawing, nor the order of the strokes.

Later reviews ask for the character once, from memory. **Practise first** goes back to the steps. After **Again**, the next
time starts at step 2. A card with this type is not asked as the plain card any more. If you add other types to it, they
take turns with the writing; to practise reading the character too, add one of them, for example a typed answer.

To add it, choose **Handwriting** under **Card types**. What to write is filled in when the card has a word in a script
other than Latin. The question is the side of the card without that word; if both sides have it, write a question of your
own. AI does not suggest this type, but an assistant connected through MCP can add it to many cards when you ask.

The phone app asks these cards too. The switch in **Settings › Card types** counts for this computer only; the phone has its
own **Handwriting** switch in its settings.

A character can look different in Chinese and Japanese. BrainSpace shows the Japanese shape when the card has kana
on it, for example the reading.

## Settings for card types

In **Settings › Card types**:

- **Card types:** the whole feature on or off. Off, every card is studied as front and back, and the editors
  and the PDF quiz hide card types.
- **While studying:** which types come up. A type that is off is kept on the card but not asked.
- **New cards:** let AI add types to every card you add. Shown with an AI plug-in that suggests card types.
- **Typed answers:** also ask cards without a typed answer type as one, with the back as the answer.
- **Checking:** whether AI checks typed answers. Shown with an AI plug-in that judges them.

## Printing a quiz

When you print a deck as PDF, **Cards › Quiz to tick** prints cards with other types as tasks on paper: boxes
to tick, items to connect with a line, steps to number and gaps to fill in. The answers are printed below each
task or at the end. See [Printing as PDF](help:data#printing-as-pdf).
