# Reading on, and two questions

Built 2026-12-31.

## "Continue my book"

Said in a hands-free session, or typed. Matched on the device (`src/lib/readOn.ts`), so it is free and instant: the last book opens on the page it was left on and is read aloud. "Keep reading", "read to me", "pick up where I left off" and "continue reading Walden" work too. The page comes from this device, or from the reading log when the book was read somewhere else. Said any other way, Chat does the same with `open_view` → `continue`.

## Two questions after a chapter

When Listen reaches the end of a chapter and at least half of it was heard, Bookworm offers two questions (`src/lib/chapterQuiz.ts`).

- **Hands-free on**: the book waits. "Yes" starts, "no" or twelve quiet seconds reads on, anything else goes to Chat. "I don't know", "repeat the question" and "stop asking me questions" are understood.
- **Hands-free off**: a card. The book reads on under it and pauses only for a yes. "Say it" opens the microphone for these questions and closes it again.

"Quiz me" on the Read tab asks about the chapter on screen.

The background model writes the questions from the chapter's own words, and judges answers kindly, because speech recognition gets words wrong. If it can't judge, the answer is read out and they say whether they had it. A question costs nothing unless someone says yes.

A missed question comes back the next day, then after 3 days, then after 10 (`src/lib/recallStore.ts`). One answered right the first time is not kept. They are saved on the device, and on the account once `20261231140000_recall_questions.sql` is applied.

Off switch: Listen → More → Questions after a chapter.

## The simple library

Someone with no shelves and up to 12 books sees the book they are in, "Read to me", "Ask this book", and their other books (`src/components/SimpleShelf.tsx`). "Show shelves, sorting and more" opens the full library for good; its menu has the way back. Anyone with a shelf keeps the full library (`src/lib/simpleLibrary.ts`).

## Checking it

```
npx vite build && node docs/read-on/look.mjs /tmp/shots   # about 45 seconds
npx vitest run src/test/readOnQuiz.test.ts
```

The microphone, the voice and the model are scripted in that check. Never tried with real ones.
