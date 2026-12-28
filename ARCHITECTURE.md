# Architecture

A single Node process serves the API and the static client. Persistence is one SQLite file.
The whole thing is about 1,400 lines, including tests.

```
Browser (vanilla JS SPA)
   |  fetch, JSON + raw file bodies, session cookie
   v
Express app (src/app.js)
   |-- auth middleware: HMAC-signed session cookie -> req.user
   |-- routes: documents, shares, import, meta
   |-- validation + error handler (JSON errors, no stack traces to clients)
   v
SQLite (better-sqlite3, WAL, foreign keys on)
   tables: users, documents, shares, uploads
```

## What I prioritised, and why

The brief rewards depth over breadth, so I picked the editing loop and the sharing model and made
them feel finished rather than shipping six half-features.

1. **The editing loop.** Create, rename, type, format, autosave, reopen with formatting intact. This
   is the flow a reviewer will judge the product on, so it got the most attention: autosave with a
   visible saved state, sticky toolbar, keyboard shortcuts, and formatting stored as HTML so it
   round-trips exactly.
2. **Access logic.** Owner, editor, viewer, enforced on the server for every route, not just hidden
   in the UI. Sharing is the part most likely to be faked in a take-home, so it is real: rows in the
   database, a 404 for outsiders (not a 403, which would leak existence), 403 for viewers trying to
   write, owner-only share and delete.
3. **Import that produces something editable.** Markdown becomes real headings, lists, bold and
   italic instead of a `<pre>` blob. Word files go through `mammoth`. Files are recorded in an
   `uploads` table so the document knows where its content came from.

## Data model

- `users(id, name, email, color)` - seeded demo accounts, one password for all.
- `documents(id, title, content, owner_id, created_at, updated_at)` - `content` is sanitised HTML.
- `shares(document_id, user_id, role, created_at)` - composite primary key, `role` constrained to
  `editor` / `viewer` in the schema.
- `uploads(id, document_id, filename, mime_type, byte_size, created_at)` - import history per document.

Access is resolved in one place (`accessTo` in `src/app.js`): owner if `documents.owner_id` matches,
otherwise the role from `shares`, otherwise nothing. Every route calls it, so there is one code path
to audit.

## Decisions and trade-offs

**HTML storage, not a document model.** A structured JSON document model (ProseMirror style) is the
right long-term answer, but it doubles the work: an editor integration, a schema, and serialisation
both ways. HTML with a strict allow-list sanitiser gives correct formatting persistence in a fraction
of the time. Cost: merging concurrent edits would be hard, and the sanitiser is the security
boundary, so it is allow-list based and covered by tests.

**`contenteditable` + `document.execCommand`.** Deprecated but still supported in every browser, and
it gives bold, italic, underline, headings and lists with correct selection handling for free. A real
editor library (TipTap, ProseMirror, Lexical) would be the choice with more time, and would make
real-time collaboration realistic. Cost: no custom node types, and some formatting quirks that a
proper editor would handle.

**No real-time collaboration.** Real-time needs a WebSocket layer plus either CRDTs or operational
transforms, and half-finished live editing looks worse than none. Instead: autosave plus a last-write
wins model, and the last-saved time is visible. This is the first thing I would add next.

**SQLite over Postgres.** One file, zero setup, and the reviewer can run it with `npm install && npm
start`. The schema is plain SQL with foreign keys, so moving to Postgres is a driver change plus
small query edits (`ON CONFLICT` is already used for shares). Cost: single-writer, and on free hosts
with ephemeral disks the file is rebuilt on restart.

**Cookie session over JWT.** An HMAC-signed cookie with an expiry, `HttpOnly` and `SameSite=Lax`.
No refresh-token machinery to get wrong, and logout is a cleared cookie. It is still mocked auth: any
seeded user with the demo password can sign in, which is what the brief allows.

**Raw uploads instead of multipart.** The import routes take the file bytes as the request body with
the file name in `X-Filename`. That removes a multipart dependency (`multer`) and its parser surface
from the project. It is less conventional than `multipart/form-data`, so it is documented in the
README and the client does the encoding.

**Sanitising on write.** Content is sanitised before it is stored, not on render. The client sets
`innerHTML`, so anything in the database must already be safe. Allow-list: a fixed tag set, no event
attributes, `style` limited to `text-align`, links limited to `http`, `https`, `mailto` and relative
URLs.

## Request flow examples

Saving an edit: editor `input` -> 700 ms debounce -> `PATCH /api/documents/:id` with title and
HTML -> role check -> title and content validation (title 1-120 chars, content max 512 KB) ->
`sanitizeHtml` -> update row + `updated_at` -> client shows "Saved HH:MM".

Sharing: owner opens the dialog -> `POST /api/documents/:id/shares {email, role}` -> owner check ->
user lookup by email (`404` if unknown) -> self-share rejected (`400`) -> upsert share -> share list
returned and re-rendered.

Import: file input -> `POST /api/import` with the raw bytes and `X-Filename` -> extension check
(`415` if unsupported) -> `.md`/`.txt` converted by a small Markdown converter, `.docx` by mammoth ->
sanitised -> new document row + upload row -> client opens it.

## Where this would go next

1. Real-time editing with a CRDT (Yjs) and presence indicators.
2. Version history, using the same document row plus an append-only revisions table.
3. Share links with expiry, so people outside the seeded accounts can read a document.
4. Postgres plus object storage for uploads, which also fixes the ephemeral-disk problem on free
   hosts.
