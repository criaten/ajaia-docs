---
title: Ajaia Docs
emoji: 📝
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
short_description: Collaborative document editor with rich text, import and sharing
---

# Ajaia Docs

A small, full-stack collaborative document editor built for the Ajaia AI-Native Assessment.
Create a document, write with basic rich text, import a file, share it with a teammate, and
come back later with everything still there.

Live demo: **https://ajaia-docs-production-d5a0dfb0.up.railway.app** (free Railway plan, builds from the
`Dockerfile`). The same code runs locally with `npm install && npm start`.

This README is also the Space card, so it starts with the Spaces frontmatter above.

---

## Quick start

Requires **Node.js 20 or newer** (tested on 22). No database server, no paid services, no API keys.

```bash
npm install
npm start
```

Open <http://localhost:3000>.

The first start creates `data/ajaia.db` and seeds four demo users plus a few documents.

Run the test suite:

```bash
npm test
```

### Demo accounts

Every seeded account uses the password **`demo1234`**.

| Email | Name | What it is for |
| --- | --- | --- |
| `amaar@ajaia.dev` | Amaar Helmy | Owner of the seeded documents |
| `sara@ajaia.dev` | Sara Nabil | Already has editor access to "Q1 roadmap draft" |
| `omar@ajaia.dev` | Omar Hany | Has view-only access to "Design review notes" |
| `layla@ajaia.dev` | Layla Fahmy | Useful as the "no access" case |

To try the sharing flow in 30 seconds: sign in as Amaar, open a document, click **Share**, grant
`sara@ajaia.dev` editor access, sign out, sign in as Sara, switch to **Shared with me**, open the
document and edit it. Sign back in as Amaar and the edit is there.

---

## What it does

**Documents**
- Create a document, rename it inline, edit it, save it, reopen it.
- Autosave (700 ms after you stop typing) plus an explicit save with `Ctrl/Cmd+S`.
- Rich text: bold, italic, underline, H1/H2/H3, bulleted list, numbered list, undo/redo, clear formatting.

**File import**
- Import `.txt`, `.md`, `.markdown` or `.docx` as a new document, or insert a file into the document you have open.
- Markdown is converted to real rich text (headings, lists, bold, italic, inline code, links, code fences, blockquotes).
- Word files go through `mammoth` and are converted to editable HTML.
- Supported types are stated in the sidebar under the import button and enforced on the server (unsupported types get a `415` with the supported list in the message).
- Limit: 5 MB per file.

**Sharing**
- Every document has one owner.
- The owner can grant another user `editor` or `viewer` access, and revoke it.
- The sidebar splits **Owned** and **Shared with me**, and shared items show their role and the owner's name.
- Editors can change content and title. Viewers get a read-only editor and no share or delete controls.
- Only the owner can change sharing or delete the document.

**Persistence**
- SQLite (via `better-sqlite3`), one file, WAL mode, foreign keys on.
- Formatting is stored as sanitised HTML, so it survives refresh and re-login unchanged.
- Sharing rows are in the database too, so access rules survive restarts.

---

## Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATABASE_FILE` | `./data/ajaia.db` | SQLite file location |
| `SESSION_SECRET` | a development placeholder | HMAC key for the session cookie. Set a real random value in production. |
| `DEMO_PASSWORD` | `demo1234` | Password shared by the seeded accounts |

Example:

```bash
PORT=8080 SESSION_SECRET="$(openssl rand -hex 32)" npm start
```

---

## HTTP API

All routes are JSON except the import routes, which take the raw file bytes and the file name in
the `X-Filename` header (URL-encoded).

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/meta` | Supported file types, upload limit, demo accounts |
| `POST` | `/api/login` | `{email, password}` → sets an HTTP-only session cookie |
| `POST` | `/api/logout` | Clears the cookie |
| `GET` | `/api/me` | Current user |
| `GET` | `/api/documents` | `{owned: [...], shared: [...]}` |
| `POST` | `/api/documents` | Create, optional `{title}` |
| `GET` | `/api/documents/:id` | Document plus role, shares (owner only) and import history |
| `PATCH` | `/api/documents/:id` | Update `{title?, content?}` (owner or editor) |
| `DELETE` | `/api/documents/:id` | Delete (owner only) |
| `GET` | `/api/documents/:id/shares` | Share list (owner only) |
| `POST` | `/api/documents/:id/shares` | `{email, role}` where role is `editor` or `viewer` (owner only) |
| `DELETE` | `/api/documents/:id/shares/:userId` | Revoke access (owner only) |
| `POST` | `/api/import` | Raw file body + `X-Filename` → new document |
| `POST` | `/api/documents/:id/import` | Raw file body + `X-Filename` → append to an existing document |
| `GET` | `/healthz` | Health check used by the host |

Errors are always `{ "error": { "code": "...", "message": "..." } }` with a matching status code
(`400` validation, `401` not signed in, `403` read-only or not the owner, `404` missing document or
user, `413` payload too large, `415` unsupported file type).

---

## Tests

```bash
npm test
```

`node --test` against the real Express app with an in-memory SQLite database. 13 tests cover:

- login success and failure, and rejection of unauthenticated requests
- create, rename, save and reopen, asserting that `<h1>`, `<b>`, `<i>`, `<u>`, `<ul>`, `<ol>` survive the round trip
- HTML sanitisation (script tags, `onclick`, `<img onerror>`, `javascript:` links are removed)
- title and payload validation (`400`), unknown documents (`404`)
- sharing: grant, editor can write, editor cannot share, outsider gets `404`, self-share `400`, unknown email `404`, revoke removes access
- viewer role cannot edit or delete (`403`)
- markdown import creates a formatted document; import into an existing document appends
- unsupported file type (`415`), empty file (`400`), missing file name (`400`)
- `.docx` upload is converted to rich text (fixture in `test/fixtures/sample.docx`)
- unicode file names survive import (Arabic file name, title and content)
- oversized content (`413` `content_too_large`) and oversized uploads (`413` `payload_too_large`)

---

## Deploying

The app is a single Node process with a SQLite file, so any container or Node host works. This
submission runs on **Railway's free plan** (no card), built from the `Dockerfile` in the repository
root. [`docs/DEPLOY.md`](docs/DEPLOY.md) documents that path, plus Render (`render.yaml`) as an
alternative.

Note on free hosting: the service sleeps after a few minutes without traffic (the first request
afterwards takes 20 to 40 seconds) and its filesystem is ephemeral, so the SQLite file is recreated
and reseeded on each deploy or restart. That is fine for a review session; a persistent volume or
Postgres is the fix, and it is called out in `ARCHITECTURE.md`.

---

## Project layout

```
src/
  server.js     process entry point: opens the database, seeds if empty, listens
  app.js        Express app factory: routes, auth, validation, error handling
  db.js         SQLite schema and connection helper
  auth.js       HMAC-signed session cookie helpers
  sanitize.js   allow-list HTML sanitiser and plain-text excerpting
  convert.js    .txt / .md / .docx to rich text HTML
  seed.js       demo users and documents
public/
  index.html    app shell (login, sidebar, editor, share dialog)
  app.js        client logic: documents, autosave, toolbar, sharing, import
  styles.css    styling
test/
  api.test.js   end-to-end API tests
docs/
  DEPLOY.md     Render deployment steps
  screenshots/  walkthrough screenshots
  demo.gif      short walkthrough GIF
```

---

## What works, what does not

Working end to end: create, rename, edit, format, autosave, save, reopen, import `.txt`/`.md`/`.docx`
as a new document or into an open one, owner/editor/viewer access, share and revoke, owned versus
shared lists, validation and error messages, persistence across refresh and across sessions.

Not built: real-time collaboration (no WebSocket or CRDT layer, so two people editing the same
document at once will overwrite each other), comments, version history, export, share links, and
per-document granular permissions beyond editor/viewer. See `SUBMISSION.md` for the next 2 to 4
hours of work.
