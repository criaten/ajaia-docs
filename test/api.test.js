'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { openDatabase } = require('../src/db');
const { seedDatabase } = require('../src/seed');
const { createApp } = require('../src/app');

const DEMO_PASSWORD = 'demo1234';

let db;
let server;
let baseUrl;

before(async () => {
  db = openDatabase(':memory:');
  seedDatabase(db);
  const app = createApp({ db });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

async function login(email, password = DEMO_PASSWORD) {
  const res = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const cookie = res.headers.get('set-cookie');
  const data = await res.json().catch(() => ({}));
  return { res, data, cookie: cookie ? cookie.split(';')[0] : null };
}

async function call(path, { method = 'GET', body, cookie, headers = {}, raw } = {}) {
  const init = { method, headers: { ...headers } };
  if (cookie) init.headers.cookie = cookie;
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  } else if (raw !== undefined) {
    init.body = raw;
  }
  const res = await fetch(`${baseUrl}${path}`, init);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { res, data };
}

test('login rejects a bad password and accepts a seeded account', async () => {
  const bad = await login('amaar@ajaia.dev', 'wrong-password');
  assert.equal(bad.res.status, 401);
  assert.equal(bad.data.error.code, 'invalid_credentials');

  const good = await login('amaar@ajaia.dev');
  assert.equal(good.res.status, 200);
  assert.equal(good.data.user.email, 'amaar@ajaia.dev');
  assert.match(good.cookie, /^ajaia_session=/);
});

test('unauthenticated requests are rejected', async () => {
  const { res, data } = await call('/api/documents');
  assert.equal(res.status, 401);
  assert.equal(data.error.code, 'not_authenticated');
});

test('create, rename, save and reopen a document with formatting preserved', async () => {
  const { cookie } = await login('amaar@ajaia.dev');

  const created = await call('/api/documents', {
    method: 'POST',
    cookie,
    body: { title: 'Test doc' }
  });
  assert.equal(created.res.status, 201);
  const id = created.data.document.id;

  const html =
    '<h1>Quarterly plan</h1><p><b>Bold</b> <i>italic</i> <u>underline</u></p>' +
    '<ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>';
  const saved = await call(`/api/documents/${id}`, { method: 'PATCH', cookie, body: { content: html } });
  assert.equal(saved.res.status, 200);

  const renamed = await call(`/api/documents/${id}`, {
    method: 'PATCH',
    cookie,
    body: { title: 'Renamed plan' }
  });
  assert.equal(renamed.data.document.title, 'Renamed plan');

  // Reopen in a fresh request: formatting must survive the round trip.
  const reopened = await call(`/api/documents/${id}`, { cookie });
  assert.equal(reopened.res.status, 200);
  assert.equal(reopened.data.document.title, 'Renamed plan');
  for (const fragment of ['<h1>', '<b>', '<i>', '<u>', '<ul>', '<ol>']) {
    assert.ok(reopened.data.document.content.includes(fragment), `expected ${fragment} to survive`);
  }

  const list = await call('/api/documents', { cookie });
  assert.ok(list.data.owned.some((doc) => doc.id === id));
});

test('content is sanitised before it is stored', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const created = await call('/api/documents', { method: 'POST', cookie, body: { title: 'XSS check' } });
  const id = created.data.document.id;

  const nasty =
    '<p onclick="alert(1)">safe text</p><script>alert(2)</script>' +
    '<img src=x onerror="alert(3)"><a href="javascript:alert(4)">link</a>';
  const saved = await call(`/api/documents/${id}`, { method: 'PATCH', cookie, body: { content: nasty } });
  const content = saved.data.document.content;

  assert.ok(content.includes('safe text'));
  assert.ok(!/onclick/i.test(content));
  assert.ok(!/<script/i.test(content));
  assert.ok(!/<img/i.test(content));
  assert.ok(!/javascript:/i.test(content));
});

test('title and payload validation return 400/413 instead of crashing', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const created = await call('/api/documents', { method: 'POST', cookie, body: { title: 'Valid' } });
  const id = created.data.document.id;

  const emptyTitle = await call(`/api/documents/${id}`, { method: 'PATCH', cookie, body: { title: '   ' } });
  assert.equal(emptyTitle.res.status, 400);
  assert.equal(emptyTitle.data.error.code, 'invalid_title');

  const longTitle = await call(`/api/documents/${id}`, {
    method: 'PATCH',
    cookie,
    body: { title: 'x'.repeat(200) }
  });
  assert.equal(longTitle.res.status, 400);

  const nothing = await call(`/api/documents/${id}`, { method: 'PATCH', cookie, body: {} });
  assert.equal(nothing.res.status, 400);

  const missing = await call('/api/documents/doc_does_not_exist', { cookie });
  assert.equal(missing.res.status, 404);
});

test('sharing grants editor access, blocks outsiders and is owner-only', async () => {
  const owner = await login('amaar@ajaia.dev');
  const created = await call('/api/documents', {
    method: 'POST',
    cookie: owner.cookie,
    body: { title: 'Shared with Sara' }
  });
  const id = created.data.document.id;

  const shared = await call(`/api/documents/${id}/shares`, {
    method: 'POST',
    cookie: owner.cookie,
    body: { email: 'sara@ajaia.dev', role: 'editor' }
  });
  assert.equal(shared.res.status, 201);
  assert.equal(shared.data.shares.length, 1);
  assert.equal(shared.data.shares[0].role, 'editor');

  const sara = await login('sara@ajaia.dev');
  const saraList = await call('/api/documents', { cookie: sara.cookie });
  assert.ok(saraList.data.shared.some((doc) => doc.id === id), 'document appears under shared');
  assert.ok(!saraList.data.owned.some((doc) => doc.id === id), 'document is not owned by Sara');

  const saraEdit = await call(`/api/documents/${id}`, {
    method: 'PATCH',
    cookie: sara.cookie,
    body: { content: '<p>Sara was here</p>' }
  });
  assert.equal(saraEdit.res.status, 200);

  const saraShare = await call(`/api/documents/${id}/shares`, {
    method: 'POST',
    cookie: sara.cookie,
    body: { email: 'layla@ajaia.dev', role: 'viewer' }
  });
  assert.equal(saraShare.res.status, 403);

  const layla = await login('layla@ajaia.dev');
  const outsider = await call(`/api/documents/${id}`, { cookie: layla.cookie });
  assert.equal(outsider.res.status, 404);

  const selfShare = await call(`/api/documents/${id}/shares`, {
    method: 'POST',
    cookie: owner.cookie,
    body: { email: 'amaar@ajaia.dev', role: 'editor' }
  });
  assert.equal(selfShare.res.status, 400);

  const unknown = await call(`/api/documents/${id}/shares`, {
    method: 'POST',
    cookie: owner.cookie,
    body: { email: 'nobody@example.com', role: 'editor' }
  });
  assert.equal(unknown.res.status, 404);

  const revoked = await call(`/api/documents/${id}/shares/usr_sara`, { method: 'DELETE', cookie: owner.cookie });
  assert.equal(revoked.res.status, 200);
  assert.equal(revoked.data.shares.length, 0);

  const afterRevoke = await call(`/api/documents/${id}`, { cookie: sara.cookie });
  assert.equal(afterRevoke.res.status, 404);
});

test('a viewer cannot edit or delete the document', async () => {
  const owner = await login('amaar@ajaia.dev');
  const created = await call('/api/documents', {
    method: 'POST',
    cookie: owner.cookie,
    body: { title: 'Viewer only' }
  });
  const id = created.data.document.id;
  await call(`/api/documents/${id}/shares`, {
    method: 'POST',
    cookie: owner.cookie,
    body: { email: 'omar@ajaia.dev', role: 'viewer' }
  });

  const omar = await login('omar@ajaia.dev');
  const read = await call(`/api/documents/${id}`, { cookie: omar.cookie });
  assert.equal(read.res.status, 200);
  assert.equal(read.data.document.can_edit, false);

  const write = await call(`/api/documents/${id}`, {
    method: 'PATCH',
    cookie: omar.cookie,
    body: { content: '<p>nope</p>' }
  });
  assert.equal(write.res.status, 403);
  assert.equal(write.data.error.code, 'read_only');

  const del = await call(`/api/documents/${id}`, { method: 'DELETE', cookie: omar.cookie });
  assert.equal(del.res.status, 403);
});

test('importing a markdown file creates a new formatted document', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const markdown = [
    '# Imported heading',
    '',
    'Some **bold** text and a [link](https://example.com).',
    '',
    '- first bullet',
    '- second bullet',
    ''
  ].join('\n');

  const imported = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: {
      'content-type': 'text/markdown',
      'x-filename': encodeURIComponent('meeting-notes.md')
    },
    raw: markdown
  });

  assert.equal(imported.res.status, 201);
  assert.equal(imported.data.imported_as, 'markdown');
  const doc = imported.data.document;
  assert.equal(doc.title, 'meeting notes');
  assert.ok(doc.content.includes('<h1>Imported heading</h1>'));
  assert.ok(doc.content.includes('<strong>bold</strong>'));
  assert.ok(doc.content.includes('<li>first bullet</li>'));
  assert.equal(doc.imports.length, 1);
  assert.equal(doc.imports[0].filename, 'meeting-notes.md');
});

test('importing into an existing document appends content', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const created = await call('/api/documents', { method: 'POST', cookie, body: { title: 'Existing' } });
  const id = created.data.document.id;
  await call(`/api/documents/${id}`, { method: 'PATCH', cookie, body: { content: '<p>Existing body</p>' } });

  const imported = await call(`/api/documents/${id}/import`, {
    method: 'POST',
    cookie,
    headers: { 'content-type': 'text/plain', 'x-filename': encodeURIComponent('appendix.txt') },
    raw: 'Extra paragraph from a text file'
  });

  assert.equal(imported.res.status, 200);
  assert.ok(imported.data.document.content.includes('Existing body'));
  assert.ok(imported.data.document.content.includes('Extra paragraph from a text file'));
});

test('unsupported file types and empty uploads are rejected with clear errors', async () => {
  const { cookie } = await login('amaar@ajaia.dev');

  const unsupported = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: { 'content-type': 'application/pdf', 'x-filename': encodeURIComponent('cv.pdf') },
    raw: 'not really a pdf'
  });
  assert.equal(unsupported.res.status, 415);
  assert.equal(unsupported.data.error.code, 'unsupported_file_type');
  assert.match(unsupported.data.error.message, /\.docx/);

  const empty = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: { 'content-type': 'text/plain', 'x-filename': encodeURIComponent('empty.txt') },
    raw: ''
  });
  assert.equal(empty.res.status, 400);

  const noFilename = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: { 'content-type': 'text/plain' },
    raw: 'hello'
  });
  assert.equal(noFilename.res.status, 400);
});

test('docx upload is converted to editable rich text', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const fs = require('node:fs');
  const path = require('node:path');
  const fixture = path.join(__dirname, 'fixtures', 'sample.docx');
  const buffer = fs.readFileSync(fixture);

  const imported = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'x-filename': encodeURIComponent('sample.docx')
    },
    raw: buffer
  });

  assert.equal(imported.res.status, 201);
  assert.equal(imported.data.imported_as, 'docx');
  assert.match(imported.data.document.content, /Sample docx from Word/);
  assert.match(imported.data.document.content, /<strong>Bold paragraph<\/strong>/);
});

test('unicode file names survive the import round trip', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const imported = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: { 'content-type': 'text/markdown', 'x-filename': encodeURIComponent('ملاحظات-الاجتماع.md') },
    raw: '# عنوان\n\nنص عربي'
  });

  assert.equal(imported.res.status, 201);
  assert.equal(imported.data.document.title, 'ملاحظات الاجتماع');
  assert.ok(imported.data.document.content.includes('نص عربي'));
  assert.equal(imported.data.document.imports[0].filename, 'ملاحظات-الاجتماع.md');
});

test('oversized content and oversized uploads are rejected with 413', async () => {
  const { cookie } = await login('amaar@ajaia.dev');
  const created = await call('/api/documents', { method: 'POST', cookie, body: { title: 'Too big' } });
  const id = created.data.document.id;

  const bigContent = await call(`/api/documents/${id}`, {
    method: 'PATCH',
    cookie,
    body: { content: '<p>' + 'x'.repeat(600 * 1024) + '</p>' }
  });
  assert.equal(bigContent.res.status, 413);
  assert.equal(bigContent.data.error.code, 'content_too_large');

  const bigUpload = await call('/api/import', {
    method: 'POST',
    cookie,
    headers: { 'content-type': 'text/plain', 'x-filename': encodeURIComponent('huge.txt') },
    raw: 'y'.repeat(6 * 1024 * 1024)
  });
  assert.equal(bigUpload.res.status, 413);
  assert.equal(bigUpload.data.error.code, 'payload_too_large');
});
