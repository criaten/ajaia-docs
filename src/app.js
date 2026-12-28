'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');

const { sanitizeHtml, toPlainText } = require('./sanitize');
const { fileToDocument, SUPPORTED_EXTENSIONS } = require('./convert');
const { readSession, sessionCookieHeader, clearCookieHeader } = require('./auth');

const MAX_TITLE_LENGTH = 120;
const MAX_CONTENT_BYTES = 512 * 1024;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const SHARE_ROLES = new Set(['editor', 'viewer']);

const DEFAULT_SESSION_SECRET = 'dev-only-insecure-session-secret';
const DEFAULT_DEMO_PASSWORD = 'demo1234';

function nowIso() {
  return new Date().toISOString();
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function publicUser(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, email: row.email, color: row.color };
}

function excerpt(content) {
  return toPlainText(content).slice(0, 140);
}

/**
 * Build the Express app. The database is injected so tests can use `:memory:`.
 */
function createApp({ db, sessionSecret = DEFAULT_SESSION_SECRET, demoPassword = DEFAULT_DEMO_PASSWORD } = {}) {
  if (!db) throw new Error('createApp requires a database');

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const rawBody = express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES });

  const statements = {
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userByEmail: db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)'),
    otherUsers: db.prepare('SELECT * FROM users WHERE id != ? ORDER BY name'),
    ownedDocs: db.prepare(`
      SELECT d.*, u.name AS owner_name, u.email AS owner_email, u.color AS owner_color
      FROM documents d JOIN users u ON u.id = d.owner_id
      WHERE d.owner_id = ? ORDER BY d.updated_at DESC
    `),
    sharedDocs: db.prepare(`
      SELECT d.*, u.name AS owner_name, u.email AS owner_email, u.color AS owner_color, s.role AS share_role
      FROM shares s
      JOIN documents d ON d.id = s.document_id
      JOIN users u ON u.id = d.owner_id
      WHERE s.user_id = ? ORDER BY d.updated_at DESC
    `),
    docById: db.prepare(`
      SELECT d.*, u.name AS owner_name, u.email AS owner_email, u.color AS owner_color
      FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = ?
    `),
    shareFor: db.prepare('SELECT role FROM shares WHERE document_id = ? AND user_id = ?'),
    sharesForDoc: db.prepare(`
      SELECT s.role, s.created_at, u.id, u.name, u.email, u.color
      FROM shares s JOIN users u ON u.id = s.user_id
      WHERE s.document_id = ? ORDER BY u.name
    `),
    upsertShare: db.prepare(`
      INSERT INTO shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role
    `),
    deleteShare: db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?'),
    insertDoc: db.prepare(
      'INSERT INTO documents (id, title, content, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ),
    updateDoc: db.prepare('UPDATE documents SET title = ?, content = ?, updated_at = ? WHERE id = ?'),
    deleteDoc: db.prepare('DELETE FROM documents WHERE id = ?'),
    uploadsForDoc: db.prepare(
      'SELECT filename, mime_type, byte_size, created_at FROM uploads WHERE document_id = ? ORDER BY created_at DESC'
    ),
    insertUpload: db.prepare(
      'INSERT INTO uploads (id, document_id, filename, mime_type, byte_size, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
  };

  // ---------------------------------------------------------------- helpers

  function accessTo(documentId, userId) {
    const row = statements.docById.get(documentId);
    if (!row) return null;
    if (row.owner_id === userId) return { row, role: 'owner' };
    const share = statements.shareFor.get(documentId, userId);
    if (!share) return null;
    return { row, role: share.role };
  }

  function canEdit(role) {
    return role === 'owner' || role === 'editor';
  }

  function summary(row, role) {
    return {
      id: row.id,
      title: row.title,
      excerpt: excerpt(row.content),
      role,
      created_at: row.created_at,
      updated_at: row.updated_at,
      owner: { id: row.owner_id, name: row.owner_name, email: row.owner_email, color: row.owner_color }
    };
  }

  function detail(row, role, userId) {
    const payload = {
      ...summary(row, role),
      content: row.content
    };
    if (role === 'owner') {
      payload.shares = statements.sharesForDoc.all(row.id).map((share) => ({
        user: { id: share.id, name: share.name, email: share.email, color: share.color },
        role: share.role,
        created_at: share.created_at
      }));
    }
    payload.imports = statements.uploadsForDoc.all(row.id);
    payload.can_edit = canEdit(role);
    return payload;
  }

  function validateTitle(value) {
    if (typeof value !== 'string') throw httpError(400, 'invalid_title', 'Title must be a string');
    const title = value.trim();
    if (!title) throw httpError(400, 'invalid_title', 'Title cannot be empty');
    if (title.length > MAX_TITLE_LENGTH) {
      throw httpError(400, 'invalid_title', `Title must be ${MAX_TITLE_LENGTH} characters or fewer`);
    }
    return title;
  }

  function validateContent(value) {
    if (typeof value !== 'string') throw httpError(400, 'invalid_content', 'Content must be a string');
    if (Buffer.byteLength(value, 'utf8') > MAX_CONTENT_BYTES) {
      throw httpError(413, 'content_too_large', 'Document content is too large (max 512 KB)');
    }
    return sanitizeHtml(value);
  }

  // -------------------------------------------------------------- middleware

  app.use((req, res, next) => {
    const userId = readSession(req, sessionSecret);
    req.user = userId ? statements.userById.get(userId) || null : null;
    next();
  });

  function requireAuth(req, res, next) {
    if (!req.user) return next(httpError(401, 'not_authenticated', 'Sign in to continue'));
    next();
  }

  // -------------------------------------------------------------------- meta

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/api/meta', (req, res) => {
    res.json({
      supported_extensions: SUPPORTED_EXTENSIONS,
      max_upload_bytes: MAX_UPLOAD_BYTES,
      demo_accounts: statements.otherUsers.all('').map(publicUser)
    });
  });

  // ------------------------------------------------------------------- auth

  app.post('/api/login', (req, res, next) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return next(httpError(400, 'invalid_credentials', 'Email and password are required'));
    }
    const user = statements.userByEmail.get(email.trim());
    const expected = Buffer.from(demoPassword);
    const provided = Buffer.from(password);
    const passwordOk =
      expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
    if (!user || !passwordOk) {
      return next(httpError(401, 'invalid_credentials', 'Email or password is incorrect'));
    }
    res.setHeader('Set-Cookie', sessionCookieHeader(user.id, sessionSecret));
    res.json({ user: publicUser(user) });
  });

  app.post('/api/logout', (req, res) => {
    res.setHeader('Set-Cookie', clearCookieHeader());
    res.json({ ok: true });
  });

  app.get('/api/me', (req, res, next) => {
    if (!req.user) return next(httpError(401, 'not_authenticated', 'Sign in to continue'));
    res.json({ user: publicUser(req.user) });
  });

  app.get('/api/users', requireAuth, (req, res) => {
    res.json({ users: statements.otherUsers.all(req.user.id).map(publicUser) });
  });

  // -------------------------------------------------------------- documents

  app.get('/api/documents', requireAuth, (req, res) => {
    const owned = statements.ownedDocs.all(req.user.id).map((row) => summary(row, 'owner'));
    const shared = statements.sharedDocs
      .all(req.user.id)
      .map((row) => summary(row, row.share_role));
    res.json({ owned, shared });
  });

  app.post('/api/documents', requireAuth, (req, res, next) => {
    const title = req.body && req.body.title !== undefined ? validateTitle(req.body.title) : 'Untitled document';
    const id = newId('doc');
    const ts = nowIso();
    statements.insertDoc.run(id, title, '', req.user.id, ts, ts);
    const row = statements.docById.get(id);
    res.status(201).json({ document: detail(row, 'owner', req.user.id) });
  });

  app.get('/api/documents/:id', requireAuth, (req, res, next) => {
    const access = accessTo(req.params.id, req.user.id);
    if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
    res.json({ document: detail(access.row, access.role, req.user.id) });
  });

  app.patch('/api/documents/:id', requireAuth, (req, res, next) => {
    const access = accessTo(req.params.id, req.user.id);
    if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
    if (!canEdit(access.role)) {
      return next(httpError(403, 'read_only', 'You have view-only access to this document'));
    }

    const body = req.body || {};
    if (body.title === undefined && body.content === undefined) {
      return next(httpError(400, 'nothing_to_update', 'Provide a title or content to update'));
    }

    const title = body.title === undefined ? access.row.title : validateTitle(body.title);
    const content = body.content === undefined ? access.row.content : validateContent(body.content);

    statements.updateDoc.run(title, content, nowIso(), access.row.id);
    const row = statements.docById.get(access.row.id);
    res.json({ document: detail(row, access.role, req.user.id) });
  });

  app.delete('/api/documents/:id', requireAuth, (req, res, next) => {
    const access = accessTo(req.params.id, req.user.id);
    if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
    if (access.role !== 'owner') {
      return next(httpError(403, 'owner_only', 'Only the owner can delete this document'));
    }
    statements.deleteDoc.run(access.row.id);
    res.json({ ok: true });
  });

  // ----------------------------------------------------------------- shares

  app.get('/api/documents/:id/shares', requireAuth, (req, res, next) => {
    const access = accessTo(req.params.id, req.user.id);
    if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
    if (access.role !== 'owner') {
      return next(httpError(403, 'owner_only', 'Only the owner can see the share list'));
    }
    res.json({ shares: detail(access.row, 'owner', req.user.id).shares });
  });

  app.post('/api/documents/:id/shares', requireAuth, (req, res, next) => {
    const access = accessTo(req.params.id, req.user.id);
    if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
    if (access.role !== 'owner') {
      return next(httpError(403, 'owner_only', 'Only the owner can share this document'));
    }

    const { email, role } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      return next(httpError(400, 'invalid_email', 'An email address is required'));
    }
    if (!SHARE_ROLES.has(role)) {
      return next(httpError(400, 'invalid_role', 'Role must be "editor" or "viewer"'));
    }
    const target = statements.userByEmail.get(email.trim());
    if (!target) {
      return next(
        httpError(404, 'user_not_found', 'No user with that email. Use one of the seeded demo accounts.')
      );
    }
    if (target.id === req.user.id) {
      return next(httpError(400, 'cannot_share_with_self', 'You already own this document'));
    }

    statements.upsertShare.run(access.row.id, target.id, role, nowIso());
    statements.updateDoc.run(access.row.title, access.row.content, nowIso(), access.row.id);
    res.status(201).json({ shares: detail(statements.docById.get(access.row.id), 'owner', req.user.id).shares });
  });

  app.delete('/api/documents/:id/shares/:userId', requireAuth, (req, res, next) => {
    const access = accessTo(req.params.id, req.user.id);
    if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
    if (access.role !== 'owner') {
      return next(httpError(403, 'owner_only', 'Only the owner can change sharing'));
    }
    statements.deleteShare.run(access.row.id, req.params.userId);
    res.json({ shares: detail(statements.docById.get(access.row.id), 'owner', req.user.id).shares });
  });

  // ----------------------------------------------------------------- import

  function filenameFromRequest(req) {
    const raw = req.get('x-filename') || req.query.filename || '';
    try {
      return decodeURIComponent(String(raw)).slice(0, 255);
    } catch {
      return String(raw).slice(0, 255);
    }
  }

  async function readUpload(req) {
    const filename = filenameFromRequest(req);
    if (!filename) throw httpError(400, 'missing_filename', 'Send the file name in the X-Filename header');
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (buffer.length === 0) throw httpError(400, 'empty_file', 'The uploaded file is empty');
    return { filename, buffer };
  }

  app.post('/api/import', requireAuth, rawBody, async (req, res, next) => {
    try {
      const { filename, buffer } = await readUpload(req);
      const converted = await fileToDocument({ filename, buffer });
      const id = newId('doc');
      const ts = nowIso();
      statements.insertDoc.run(id, converted.title, converted.html, req.user.id, ts, ts);
      statements.insertUpload.run(
        newId('upl'),
        id,
        filename,
        req.get('content-type') || 'application/octet-stream',
        buffer.length,
        ts
      );
      const row = statements.docById.get(id);
      res.status(201).json({ document: detail(row, 'owner', req.user.id), imported_as: converted.kind });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/documents/:id/import', requireAuth, rawBody, async (req, res, next) => {
    try {
      const access = accessTo(req.params.id, req.user.id);
      if (!access) return next(httpError(404, 'not_found', 'Document not found or not shared with you'));
      if (!canEdit(access.role)) {
        return next(httpError(403, 'read_only', 'You have view-only access to this document'));
      }
      const { filename, buffer } = await readUpload(req);
      const converted = await fileToDocument({ filename, buffer });
      const separator = access.row.content ? '<hr>' : '';
      const merged = `${access.row.content}${separator}<h2>Imported: ${filename.replace(/[<>&]/g, '')}</h2>${converted.html}`;
      const content = validateContent(merged);
      const ts = nowIso();
      statements.updateDoc.run(access.row.title, content, ts, access.row.id);
      statements.insertUpload.run(
        newId('upl'),
        access.row.id,
        filename,
        req.get('content-type') || 'application/octet-stream',
        buffer.length,
        ts
      );
      const row = statements.docById.get(access.row.id);
      res.json({ document: detail(row, access.role, req.user.id), imported_as: converted.kind });
    } catch (err) {
      next(err);
    }
  });

  // ----------------------------------------------------------------- static

  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

  app.use('/api', (req, res, next) => next(httpError(404, 'not_found', `No route for ${req.method} ${req.originalUrl}`)));

  // ----------------------------------------------------------- error handler

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    let code = err.code || 'internal_error';
    let message = err.message || 'Something went wrong';

    if (err.type === 'entity.too.large') {
      status = 413;
      code = 'payload_too_large';
      message = `File is too large. Maximum upload size is ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`;
    }
    if (err.type === 'entity.parse.failed') {
      status = 400;
      code = 'invalid_json';
      message = 'Request body is not valid JSON';
    }
    if (status >= 500) {
      console.error('[error]', err);
      message = 'Something went wrong on our side';
    }
    if (res.headersSent) return;
    res.status(status).json({ error: { code, message } });
  });

  return app;
}

module.exports = { createApp, DEFAULT_DEMO_PASSWORD, MAX_UPLOAD_BYTES, MAX_CONTENT_BYTES };
