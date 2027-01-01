# Landing page audit, 2026-12-31

Four research passes (competitors, conversion evidence, page design, what the app can truthfully claim), then a rebuild. Every page below was read that day unless marked.

## What was wrong with the old page

1. It **told** people the book answers; the sample was a small card of three fixed questions.
2. It said **Word files** work. They upload, but the reader can't open them.
3. It said **"while you drive"**. Never tested, and not safe to suggest.
4. "Start free" and "anything" are what everyone says (below).
5. Visitors come from videos in social apps, where **Google sign-in is refused**. The button was offered anyway.
6. It hid the limits: no iPhone app, the Android app is a direct download, free questions depend on a monthly supply.

## Who else is out there

| Page | Headline | Gap |
| --- | --- | --- |
| [Speechify](https://speechify.com/) | Listen to anything you read | Asking is far down; no page references |
| [Gemini Notebook](https://notebook.google/) (was NotebookLM) | Understand anything | About research; books barely appear |
| [ElevenReader](https://elevenreader.io/) | Listen to anything in voices you'll love | Never mentions asking |
| [Readwise Reader](https://readwise.io/read) | The first read-it-later app built for power readers | Dense; no spoken questions |
| [ChatPDF](https://www.chatpdf.com/) | Chat with any file, video or website | No voice. The only one to try without an account |
| [READL](https://readl.ai/) | Read anything. Listen anywhere. | Closest: hands-free talk about a chapter; no page references |
| [Audible](https://www.audible.com/) | Read as many books as you can hear | Only its own titles |

Blinkist refused to load. App-store products were not checked, so **don't claim "first" or "only"**.

**The open ground:** ask out loud, hear the answer, see the page it came from, and try that before signing up. None of the pages that loaded offers it.

## What the evidence supports

- **Strong:** no invented reviews or numbers ([FTC rule](https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers), enforced in 2026). Google sign-in is barred in embedded browsers ([policy](https://developers.google.com/identity/protocols/oauth2/policies)). Google needs real text on the page, not llms.txt or special markup ([guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide)); FAQ results ended in May 2026.
- **Medium:** speed (Rakuten's 50/50 test), plain short words, same character as the ad and then something new.
- **Weak:** sticky buttons, one main button, try-it demos. Sensible, not proven. No trustworthy test settles demo against video for an unknown brand.

## What was built

The page is the demo: an eight-page book you can talk to. See README.md. The limits get a page of their own, "The holes in it".

## Still unknown

Whether it converts better. Nothing measures visits to sign-ups yet, and no person outside the project has tried it. Never tested with a real microphone, a real phone voice, Safari, or a real visit from TikTok or Instagram. Watching five people use it on their phones would teach more than any test at this traffic.
