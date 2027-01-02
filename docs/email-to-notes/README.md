# Email to notes

Send yourself a mail with a secret code in the subject, and it becomes a note.

## How it works

1. **Settings → Account → Email to notes**: the addresses you write from, a
   secret code, and the notebook. "Make my script" shows a short script.
2. The script goes into the person's own Google account (script.google.com).
   Every five minutes it looks for mail with the code in the subject, from
   those addresses, and posts that one mail to `mail-note`.
3. `mail-note` and the database check everything again, then save a note.

**Why a script in Gmail, and not the server reading the mailbox:** reading a
mailbox from the server means keeping a password or token that opens all of it,
and Google reviews every app that asks for that. This way BookWorm only ever
receives the mails that carry the code, and holds nothing that could open the
mailbox.

## What is refused

| Check | Where |
|---|---|
| The script's key (the database keeps only its fingerprint) | database |
| Switched on | database |
| From an address on the list | script and database |
| Really from there: Gmail's own check says `dmarc=pass`, or it is in the account's Sent mail | script |
| The secret code is in the subject | script and database |
| Not saved before; 100 a day at most | database |

A note from email is always plain reading matter (`entry_type = 'fact'`),
never a tool or a program, and Chat gets every note fenced as data. Nothing in
a mail is run, opened or answered. Attachments are not taken.

## To switch it on

1. Apply `supabase/migrations/20270104120000_mail_notes.sql` (ask Lovable).
2. Deploy the `mail-note` function with JWT checking off (it has its own key).
