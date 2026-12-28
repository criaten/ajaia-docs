# Deploying

Two paths are documented here. Hugging Face Spaces is the one used for this submission, because it
is free and needs no card. Render is kept for reference, with its card requirement noted.

Target: a public URL on Render's free web service, built from the GitHub repository, with no card and
no paid add-ons.

## What the service needs

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/healthz`
- Environment: `SESSION_SECRET` (any long random string). `PORT` is injected by Render.

`render.yaml` in the repository root describes exactly this, so the repository can be deployed as a
blueprint. The manual route works the same way.

## Hugging Face Spaces (used for the submission)

Free, no card, public URL, Docker SDK.

1. Create a public Space: SDK **Docker**, hardware CPU basic (free), name `ajaia-docs`.
2. Push the repository to the Space remote:
   `git push https://<user>:<write-token>@huggingface.co/spaces/<user>/ajaia-docs main`
   (a write token from Settings, Access Tokens; delete it after the push).
3. The Space builds from the `Dockerfile`. The app listens on `0.0.0.0:7860` and stores SQLite at
   `/tmp/ajaia/ajaia.db`, which is writable and ephemeral, so the database is reseeded on restart.
4. First build takes a few minutes. Watch the build log, then open the Space URL.

## Render (free tier, requires a card on file)

## Steps

1. Push the repository to GitHub (`criaten/ajaia-docs`, public).
2. In Render: **New +** -> **Blueprint** -> pick the repository. Render reads `render.yaml` and shows
   one web service on the free plan. Approve it.
   Manual alternative: **New +** -> **Web Service** -> pick the repository -> Runtime `Node` ->
   Build `npm install` -> Start `npm start` -> Plan `Free` -> Health check `/healthz` -> add
   `SESSION_SECRET` -> **Create Web Service**.
3. Wait for the first build (about 2 to 4 minutes; `better-sqlite3` uses a prebuilt binary, and
   compiles from source if the prebuild is unavailable).
4. Open the service URL, sign in with `amaar@ajaia.dev` / `demo1234`, create a document, reload, and
   confirm it is still there.
5. Paste the URL into `SUBMISSION.md` (the `<!-- LIVE_URL -->` line) and re-deploy, so the submission
   folder contains the link too.

## Things to expect on the free plan

- **Cold start.** The instance sleeps after about 15 minutes of inactivity. The first request after
  that takes 20 to 40 seconds, then it is fast. Worth mentioning to a reviewer, or worth pinging the
  URL yourself before a demo.
- **Ephemeral disk.** No persistent disk on the free plan, so `data/ajaia.db` is recreated and
  reseeded on every deploy and every restart. Fine for a review session; the fix is a paid disk
  (`DATABASE_FILE=/var/data/ajaia.db`) or Postgres.
- **No custom domain needed.** The `onrender.com` subdomain is fine for a reviewer.

## Verification after deploy

```bash
curl -s https://<service>.onrender.com/healthz          # {"ok":true}
curl -s -X POST https://<service>.onrender.com/api/login \
  -H 'content-type: application/json' \
  -d '{"email":"amaar@ajaia.dev","password":"demo1234"}' -c /tmp/cookies.txt
curl -s https://<service>.onrender.com/api/documents -b /tmp/cookies.txt
```
