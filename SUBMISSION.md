# Submission

Ajaia AI-Native Assessment: lightweight collaborative document editor.

## What is in this folder

| Item | Where | Notes |
| --- | --- | --- |
| Source code | `src/`, `public/`, `test/` | Node + Express + SQLite backend, vanilla JS client |
| README | `README.md` | Local setup, run instructions, demo accounts, API reference |
| Architecture note | `ARCHITECTURE.md` | Scope decisions, data model, trade-offs, what comes next |
| AI workflow note | `AI_WORKFLOW.md` | Tools used, where AI helped, what was changed or rejected, how it was verified |
| This file | `SUBMISSION.md` | What is included, how to review, what is missing |
| Live URL | https://ajaia-docs-production-d5a0dfb0.up.railway.app | Free Railway deployment, no card |
| Walkthrough video | `docs/ajaia-docs-walkthrough.mp4` | 3 minutes 22 seconds, narrated with captions |
| Screenshots | `docs/screenshots/01` to `08` | Login, editor, formatting, sharing, shared view, reopen, mobile |
| Demo GIF | `docs/demo.gif` | The same flow as a short animation |
| Deployment steps | `docs/DEPLOY.md` | Exactly how the live URL was produced |

## Run it locally

```bash
npm install
npm start          # http://localhost:3000
npm test           # 13 tests
```

Node 20 or newer. No database server, no API keys, nothing to pay for.

## Review credentials

All four seeded accounts use the password **`demo1234`**:

| Email | Role in the demo |
| --- | --- |
| `amaar@ajaia.dev` | Owner of the seeded documents |
| `sara@ajaia.dev` | Editor on "Q1 roadmap draft" |
| `omar@ajaia.dev` | Viewer on "Design review notes" |
| `layla@ajaia.dev` | No access to anything, for the "not shared with you" case |

Suggested review path, about 2 minutes:

1. Sign in as `amaar@ajaia.dev`. A document opens with formatting already in it.
2. Type, select text, use bold / italic / underline / H1 / bulleted list. Watch the status change to
   "Saved 16:12". Reload the page: the formatting is still there.
3. Click **Share**, grant `sara@ajaia.dev` editor access. Click **Insert file** and import a `.md`
   file to see import into an existing document, or use **Import file** in the sidebar for a new one.
4. Sign out, sign in as `sara@ajaia.dev`, switch to **Shared with me**, open the document. She can
   edit it and cannot share it.
5. Sign out, sign in as `layla@ajaia.dev`: the document is not in her lists and `GET
   /api/documents/<id>` returns `404`.

## Deployment

**Live URL: https://ajaia-docs-production-d5a0dfb0.up.railway.app**

Deployed from the `criaten/ajaia-docs` GitHub repository on Railway's free plan (no card). It builds
from the `Dockerfile` in the repository root. Steps and alternatives are in `docs/DEPLOY.md`.

Free-tier notes for reviewers: the service sleeps after a few minutes without traffic, so the first
request can take 20 to 40 seconds to wake. The container filesystem is ephemeral, so the SQLite file
is recreated and reseeded on each deploy or restart: you always land on a working app with the four
demo accounts and the seeded documents, but documents you create are lost when the service restarts.

## Walkthrough video

`docs/ajaia-docs-walkthrough.mp4` (3 minutes 22 seconds, 1920x1200, narrated, captions burned in).
It walks through the editing loop, the import, the sharing handoff between two accounts, the scope
cuts, and how AI was used and verified. The shot list and narration script are in
`docs/VIDEO_SCRIPT.md`.

## What works

- Create, rename, edit, autosave, save, and reopen documents.
- Rich text: bold, italic, underline, H1/H2/H3, bulleted and numbered lists, undo/redo, clear formatting.
- Import `.txt`, `.md`, `.markdown` and `.docx` as a new document, or into the document you have open.
  Markdown becomes real headings, lists, bold, italic, links and code.
- Owner per document, share with another user as editor or viewer, revoke access.
- Owned versus shared lists, with role and owner shown on shared items.
- Server-side enforcement of every access rule, not just hidden buttons.
- Persistence across refresh, sign-out and sign-in, with formatting preserved.
- Validation and readable errors: empty title, oversized content, unsupported file type, empty file,
  wrong password, unknown email, self-share.
- 13 automated tests, all passing.

## What is incomplete

- **No real-time collaboration.** Two people editing the same document at the same time will
  overwrite each other; the last save wins. There is no presence, no cursor, no merge.
- **No comments, suggestions or version history.** Edits overwrite the previous content.
- **No export** to PDF or Markdown, and no share links for people outside the seeded accounts.
- **Auth is mocked**, as the brief allows: four seeded users, one shared password, no signup, no
  password reset.
- **Permissions are per document, not per section**, and there is no team or folder structure.
- **Free-tier persistence is ephemeral.** The SQLite file is rebuilt on redeploy or restart.
- **The client is a single vanilla JS file** with no build step. It is readable, but it would not
  scale to a bigger product without a framework and module boundaries.

## What another 2 to 4 hours would add

1. **Real-time editing (about 90 minutes).** Yjs over a WebSocket, bound to the existing
   `contenteditable` through a small binding layer, with presence avatars. This is the biggest gap
   against the "inspired by Google Docs" framing.
2. **Version history (about 45 minutes).** An append-only `revisions` table written on save, plus a
   side panel to preview and restore. Cheap because autosave already produces the snapshots.
3. **Share links (about 40 minutes).** A token per document, an expiry, and a read-only public route,
   so a reviewer does not need an account.
4. **Export (about 20 minutes).** Markdown export on the server, and print styles for PDF.
5. **Polish (about 30 minutes).** Empty-state guidance, a document search box, keyboard navigation in
   the sidebar, and an undo-safe "delete" with a restore window.

If I had to pick one, it would be real-time editing, because it is the difference between "a document
editor" and "a collaborative document editor".
