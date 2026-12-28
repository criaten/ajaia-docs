# AI workflow note

This is an honest account of how AI was used to build this, not a list of tools.

## What was used

A general-purpose coding agent (Claude, running as an agent with a shell and a browser) worked from
the assessment brief. No code assistant autocomplete was used inside an editor; the agent wrote
files directly, ran the app, took screenshots of it, and iterated on what it saw. No paid service or
API was required by the app itself.

## Where AI materially sped things up

- **Scaffolding the stack.** The Express app factory, SQLite schema, session cookie helpers and the
  client SPA shell were generated in one pass. Writing that by hand is maybe 2 hours of typing.
- **The HTML sanitiser and the Markdown converter.** Both are fiddly, edge-case heavy, and easy to
  get subtly wrong. Generating a first version and then testing it against attack strings was much
  faster than writing it from scratch.
- **The test suite.** 13 end-to-end tests against the real app with an in-memory database, including
  the sharing matrix (owner, editor, viewer, outsider, self-share, unknown email) and the `.docx`
  fixture. This is the part I would normally skip under time pressure, and AI made it cheap enough
  to keep.
- **Docs.** README, architecture note and this file were drafted from the code, then edited.

## What was changed or rejected

- **Rejected an editor library (TipTap / ProseMirror / Lexical).** The first suggestion was to install
  one. I rejected it: the brief is timeboxed, and a library brings a schema, plugins and bundle
  weight for formatting the browser already supports. Went with `contenteditable` plus
  `execCommand`, and documented the trade-off.
- **Rejected `multer` / `multipart/form-data`** for uploads. The agent's first version used it; the
  app takes the raw file body with the file name in a header instead. Fewer dependencies, smaller
  parser surface, one fewer thing to explain.
- **Rejected a JSON document model** for content. HTML plus an allow-list sanitiser was the faster
  correct answer for a timebox; the structured model is listed as future work instead of being
  half-built.
- **Changed the sanitiser after review.** The first version stripped disallowed tags but left the
  attributes of allowed ones, which let `onclick` through on a `<p>`. It now filters attributes
  against a per-tag allow-list, validates link schemes after decoding entities (so
  `java&#x09;script:` is caught), and restricts `style` to `text-align`. There is a test for it.
- **Fixed real UI bugs found by looking at screenshots**, not by reading code: a role badge with the
  class `editor` picked up the `.editor` document styles and rendered 540 px tall, and the login view
  stayed in the layout after sign-in because an author `display` rule beat the `hidden` attribute.
  Both were caught by taking screenshots of the running app and inspecting them.
- **Rewrote the client save path** from "save on every keystroke" to a debounced autosave with a
  visible state (`Unsaved changes` -> `Saving...` -> `Saved 16:12`) plus `Ctrl/Cmd+S`. Fewer requests,
  and the user can tell whether their work is safe.

## How correctness, UX and reliability were verified

- **Automated tests** (`npm test`): 13 tests, all passing, covering auth, CRUD, formatting round-trip,
  sanitisation, validation, the full sharing matrix, viewer read-only enforcement, and imports
  (`.md`, `.txt`, `.docx`, unsupported type, empty file, unicode file names, oversized payloads).
- **A scripted browser walkthrough** in headless Chrome: sign in as Amaar, edit a document with the
  toolbar, share it with Sara, sign out, sign in as Sara, open it from "Shared with me", sign back in
  as Amaar, and assert the edit is still there. The screenshots in `docs/screenshots/` are frames from
  that run, and `docs/demo.gif` is the same flow.
- **Manual checks** of the things tests miss: does the toolbar keep the text selection, does the
  editor still look right on a narrow screen, are error messages readable (wrong password, unknown
  email, unsupported file type, oversized upload).
- **Deliberate adversarial checks** on the sanitiser: `<script>`, `<img onerror>`, `onclick`,
  `javascript:` links and entity-encoded schemes, all asserted to be stripped in the test suite.

## What I would not claim

AI generated most of the code in this repository, and that is stated plainly rather than dressed up.
The judgement calls that shaped it were mine: what to cut, what to keep, which library not to use, and
which bugs mattered. The verification loop (tests, screenshots, adversarial input) is how I checked
that the generated code actually did what it claims.
