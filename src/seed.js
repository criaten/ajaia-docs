'use strict';

const crypto = require('node:crypto');

const SEED_USERS = [
  { id: 'usr_amaar', name: 'Amaar Helmy', email: 'amaar@ajaia.dev', color: '#2563eb' },
  { id: 'usr_sara', name: 'Sara Nabil', email: 'sara@ajaia.dev', color: '#db2777' },
  { id: 'usr_omar', name: 'Omar Hany', email: 'omar@ajaia.dev', color: '#059669' },
  { id: 'usr_layla', name: 'Layla Fahmy', email: 'layla@ajaia.dev', color: '#d97706' }
];

const SEED_DOCUMENTS = [
  {
    id: 'doc_seed_spec',
    title: 'Product spec - Shared Notes',
    owner: 'usr_amaar',
    content: [
      '<h1>Shared Notes - product spec</h1>',
      '<p><b>Goal:</b> give a small team one place to write, format and share working documents without leaving the browser.</p>',
      '<h2>Scope for this slice</h2>',
      '<ul><li>Create, rename, edit and reopen documents</li><li>Rich text: <b>bold</b>, <i>italic</i>, <u>underline</u>, headings, lists</li><li>Import <code>.txt</code>, <code>.md</code> or <code>.docx</code> files</li><li>Share a document with a teammate as editor or viewer</li></ul>',
      '<h2>Out of scope</h2>',
      '<p>Real-time multi-cursor editing, comments, version history. Those are the natural next slice - see ARCHITECTURE.md.</p>',
      '<blockquote>Rule of thumb: depth on the editing loop beats breadth across half-finished features.</blockquote>'
    ].join('')
  },
  {
    id: 'doc_seed_onboarding',
    title: 'Onboarding checklist',
    owner: 'usr_amaar',
    content: [
      '<h2>First week</h2>',
      '<ol><li>Read the product spec</li><li>Run the app locally (<code>npm install &amp;&amp; npm start</code>)</li><li>Create a document and share it with <i>Sara</i></li></ol>',
      '<p><u>Owner:</u> Amaar</p>'
    ].join('')
  },
  {
    id: 'doc_seed_roadmap',
    title: 'Q1 roadmap draft',
    owner: 'usr_sara',
    content: [
      '<h1>Q1 roadmap</h1>',
      '<p>Draft for review. Numbers are placeholders until the planning session.</p>',
      '<ul><li>Import pipeline v2 - <b>docx tables</b></li><li>Share links with expiry</li><li>Offline draft cache</li></ul>'
    ].join(''),
    shares: [{ user: 'usr_amaar', role: 'editor' }]
  },
  {
    id: 'doc_seed_design',
    title: 'Design review notes',
    owner: 'usr_omar',
    content: [
      '<h2>Design review - editor toolbar</h2>',
      '<p>Keep the toolbar to one row. Text styles first, then lists, then insert actions.</p>',
      '<p><i>Decision:</i> no colour picker in v1.</p>'
    ].join(''),
    shares: [{ user: 'usr_amaar', role: 'viewer' }]
  }
];

function seedDatabase(db) {
  const now = new Date().toISOString();
  const insertUser = db.prepare(
    'INSERT OR IGNORE INTO users (id, name, email, color, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertDoc = db.prepare(
    'INSERT OR IGNORE INTO documents (id, title, content, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertShare = db.prepare(
    'INSERT OR IGNORE INTO shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)'
  );

  const run = db.transaction(() => {
    for (const user of SEED_USERS) {
      insertUser.run(user.id, user.name, user.email, user.color, now);
    }
    for (const doc of SEED_DOCUMENTS) {
      insertDoc.run(doc.id, doc.title, doc.content, doc.owner, now, now);
      for (const share of doc.shares || []) {
        insertShare.run(doc.id, share.user, share.role, now);
      }
    }
  });
  run();
}

/** Seed only when the database is empty, so restarts never duplicate data. */
function seedIfEmpty(db) {
  const row = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (row.count === 0) {
    seedDatabase(db);
    return true;
  }
  return false;
}

module.exports = { seedDatabase, seedIfEmpty, SEED_USERS, SEED_DOCUMENTS, newId: () => crypto.randomUUID() };
