# Walkthrough video: shot list and script

Target: 4 minutes. Record the browser window at 1440 px wide, no camera needed. Keep it plain and
specific; the reviewer is checking judgement, not polish.

Before recording: `npm start`, open <http://localhost:3000>, sign in as `amaar@ajaia.dev` /
`demo1234`, and have `samples/meeting-notes.md` ready to import. Do a dry run once so the demo is not
the first time you click anything.

## 0:00 - 0:20 | What this is

> "This is Ajaia Docs, a small collaborative document editor. I had a timebox, so I picked one slice
> and finished it: write a document with formatting, import a file into it, share it with a teammate,
> and have all of it survive a refresh. Stack is Node, Express, SQLite, and a vanilla JS client, so it
> runs with npm install and npm start and needs nothing paid."

## 0:20 - 1:20 | The editing loop

Show: open the seeded document, select a sentence, apply bold, italic, underline, change a line to
Heading 2, make a bulleted list. Then reload the page.

> "Formatting is stored as HTML, sanitised on the server before it is written, so what comes back
> after a reload is exactly what I typed. Autosave fires 700 milliseconds after I stop typing, and the
> status shows the save time. Ctrl-S also forces a save."

## 1:20 - 1:50 | Import

Show: click Import file, pick `samples/meeting-notes.md`, the new document opens with headings, bold
and a list. Then show the Insert file button inside an open document.

> "Markdown becomes real rich text, not a wall of text in a pre block. Word files go through mammoth.
> Supported types are stated under the button and enforced on the server, so a .pdf gets a clear 415
> instead of a broken document."

## 1:50 - 2:50 | Sharing

Show: open a document, Share, grant `sara@ajaia.dev` editor. Sign out, sign in as Sara, open Shared
with me, edit a line, sign back in as Amaar and show the edit.

> "One owner per document. The owner can grant editor or viewer and revoke it. Every route checks
> access on the server: an outsider gets a 404 rather than a 403, a viewer gets a 403 on write, and
> only the owner can share or delete. The buttons hide too, but the API is what enforces it."

## 2:50 - 3:20 | What I cut, and why

> "No real-time collaboration. Live editing needs a CRDT and a socket layer, and half of it would look
> worse than none, so it is the first thing on the next list along with version history and share
> links. I also skipped an editor library: contenteditable plus execCommand covers the formatting the
> brief asked for, and it kept the build to one command with no bundler."

## 3:20 - 4:00 | AI usage and verification

> "I used an AI coding agent to build most of this, and I say so in the AI workflow note. It was
> fastest on the parts that are tedious and edge-case heavy: the sanitiser, the markdown converter, the
> test suite. I rejected its first suggestions twice: an editor library, and multipart uploads. It also
> introduced two real UI bugs that I only caught by screenshotting the running app, which is how I
> verify visual work. Correctness is checked by thirteen tests, including the sharing matrix and
> adversarial HTML, and by a scripted browser walkthrough of the whole flow."

## After recording

Paste the unlisted Loom or YouTube link into `SUBMISSION.md` (the `<!-- VIDEO_URL -->` line) and into a
plain `VIDEO_URL.txt` at the top of the submission folder, since the brief asks for a text file with
the video URL.
