'use strict';

/* Ajaia Docs - single-page client. No framework: one file, plain DOM. */

const state = {
  me: null,
  docs: { owned: [], shared: [] },
  tab: 'owned',
  current: null,
  pending: false,
  saving: false,
  saveTimer: null,
  toastTimer: null
};

const $ = (id) => document.getElementById(id);

/* --------------------------------------------------------------- transport */

async function api(path, options = {}) {
  const { method = 'GET', body, file } = options;
  const headers = {};
  let payload;

  if (file) {
    headers['Content-Type'] = 'application/octet-stream';
    headers['X-Filename'] = encodeURIComponent(file.name);
    payload = file;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) showLogin();
    const err = new Error((data && data.error && data.error.message) || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data && data.error && data.error.code;
    throw err;
  }
  return data;
}

/* -------------------------------------------------------------------- utils */

function toast(message, kind = 'info') {
  const node = $('toast');
  node.textContent = message;
  node.className = `toast ${kind === 'error' ? 'error' : ''}`;
  node.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { node.hidden = true; }, kind === 'error' ? 6000 : 3000);
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase();
}

function timeShort(date) {
  return new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

/* --------------------------------------------------------------------- auth */

function showLogin() {
  clearTimeout(state.saveTimer);
  $('app-view').hidden = true;
  $('doc-view').hidden = true;
  $('empty-state').hidden = false;
  $('editor').innerHTML = '';
  $('title-input').value = '';
  $('login-password').value = '';
  $('login-view').hidden = false;
  state.me = null;
  state.current = null;
  state.pending = false;
  state.docs = { owned: [], shared: [] };
  renderDocList();
}

function showApp(user) {
  state.me = user;
  $('login-view').hidden = true;
  $('app-view').hidden = false;
  $('user-chip').innerHTML = `
    <span class="avatar" style="background:${user.color}">${initials(user.name)}</span>
    <span class="who">${user.name}</span>`;
}

async function loadMeta() {
  try {
    const meta = await api('/api/meta');
    const list = $('demo-account-list');
    list.innerHTML = '';
    (meta.demo_accounts || []).forEach((account) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = account.name;
      btn.title = account.email;
      btn.addEventListener('click', () => {
        $('login-email').value = account.email;
        $('login-password').value = 'demo1234';
        $('login-email').focus();
      });
      list.appendChild(btn);
    });
  } catch (err) {
    console.warn('Could not load app metadata', err);
  }
}

async function handleLogin(event) {
  event.preventDefault();
  const errorNode = $('login-error');
  errorNode.hidden = true;
  const email = $('login-email').value.trim();
  const password = $('login-password').value;
  if (!email || !password) {
    errorNode.textContent = 'Enter an email and a password.';
    errorNode.hidden = false;
    return;
  }
  $('login-submit').disabled = true;
  try {
    const { user } = await api('/api/login', { method: 'POST', body: { email, password } });
    showApp(user);
    await loadDocuments();
    const first = state.docs.owned[0];
    if (first) await openDocument(first.id);
  } catch (err) {
    errorNode.textContent = err.message;
    errorNode.hidden = false;
  } finally {
    $('login-submit').disabled = false;
  }
}

/* ---------------------------------------------------------------- documents */

async function loadDocuments() {
  const { owned, shared } = await api('/api/documents');
  state.docs = { owned, shared };
  renderDocList();
}

function renderDocList() {
  const docs = state.docs[state.tab] || [];
  $('count-owned').textContent = state.docs.owned.length;
  $('count-shared').textContent = state.docs.shared.length;
  document.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.tab === state.tab;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  const list = $('doc-list');
  list.innerHTML = '';

  if (docs.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'list-empty';
    empty.textContent = state.tab === 'owned'
      ? 'No documents yet. Create one or import a file.'
      : 'Nothing has been shared with you yet.';
    list.appendChild(empty);
    return;
  }

  for (const doc of docs) {
    const item = document.createElement('li');
    item.className = 'doc-item' + (state.current && state.current.id === doc.id ? ' active' : '');
    item.tabIndex = 0;
    item.innerHTML = `
      <span class="doc-name"></span>
      <span class="doc-sub"></span>
      <span class="doc-excerpt"></span>`;
    item.querySelector('.doc-name').textContent = doc.title;
    item.querySelector('.doc-excerpt').textContent = doc.excerpt || 'Empty document';
    const sub = item.querySelector('.doc-sub');
    if (state.tab === 'shared') {
      sub.innerHTML = `<span class="badge role-${doc.role}">${doc.role}</span><span>by ${doc.owner.name}</span><span>· ${relativeTime(doc.updated_at)}</span>`;
    } else {
      sub.textContent = `Updated ${relativeTime(doc.updated_at)}`;
    }
    const open = () => openDocument(doc.id);
    item.addEventListener('click', open);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
    });
    list.appendChild(item);
  }
}

function upsertInList(doc) {
  const bucket = doc.role === 'owner' ? 'owned' : 'shared';
  const other = bucket === 'owned' ? 'shared' : 'owned';
  state.docs[other] = state.docs[other].filter((item) => item.id !== doc.id);
  const list = state.docs[bucket].filter((item) => item.id !== doc.id);
  list.unshift(doc);
  state.docs[bucket] = list;
  renderDocList();
}

function removeFromList(id) {
  state.docs.owned = state.docs.owned.filter((doc) => doc.id !== id);
  state.docs.shared = state.docs.shared.filter((doc) => doc.id !== id);
  renderDocList();
}

async function openDocument(id) {
  if (state.pending) await saveNow();
  try {
    const { document: doc } = await api(`/api/documents/${id}`);
    renderDocument(doc);
  } catch (err) {
    toast(err.message, 'error');
    if (err.status === 404) {
      removeFromList(id);
      closeDocument();
    }
  }
}

function closeDocument() {
  state.current = null;
  state.pending = false;
  $('doc-view').hidden = true;
  $('empty-state').hidden = false;
  renderDocList();
}

function renderDocument(doc) {
  state.current = doc;
  state.pending = false;

  $('empty-state').hidden = true;
  $('doc-view').hidden = false;

  const title = $('title-input');
  title.value = doc.title;
  title.readOnly = !doc.can_edit;

  const badge = $('role-badge');
  badge.textContent = doc.role === 'owner' ? 'Owner' : doc.role === 'editor' ? 'Can edit' : 'View only';
  badge.className = `badge role-${doc.role}`;

  const editor = $('editor');
  editor.innerHTML = doc.content;
  editor.contentEditable = doc.can_edit ? 'true' : 'false';

  document.querySelectorAll('#toolbar button').forEach((btn) => { btn.disabled = !doc.can_edit; });
  $('block-select').disabled = !doc.can_edit;
  $('share-btn').hidden = doc.role !== 'owner';
  $('delete-btn').hidden = doc.role !== 'owner';
  $('insert-file-btn').hidden = !doc.can_edit;

  $('doc-meta').textContent = `Owned by ${doc.owner.name} · updated ${relativeTime(doc.updated_at)}`;
  $('imports').textContent = (doc.imports || []).length
    ? `Imported: ${doc.imports.map((item) => item.filename).join(', ')}`
    : '';

  setStatus(doc.can_edit ? 'Saved' : 'Read-only');
  renderDocList();
}

/* ----------------------------------------------------------------- autosave */

function setStatus(text, kind = '') {
  const node = $('status');
  node.textContent = text;
  node.className = `status ${kind}`;
}

function scheduleSave() {
  if (!state.current || !state.current.can_edit) return;
  state.pending = true;
  setStatus('Unsaved changes');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveNow, 700);
}

async function saveNow() {
  if (!state.current || !state.current.can_edit || !state.pending || state.saving) return;
  clearTimeout(state.saveTimer);
  state.pending = false;
  state.saving = true;
  setStatus('Saving...', 'saving');

  try {
    const { document: doc } = await api(`/api/documents/${state.current.id}`, {
      method: 'PATCH',
      body: { title: $('title-input').value, content: $('editor').innerHTML }
    });
    state.current = { ...state.current, ...doc, shares: state.current.shares };
    upsertInList(doc);
    $('doc-meta').textContent = `Owned by ${doc.owner.name} · updated ${relativeTime(doc.updated_at)}`;
    setStatus(`Saved ${timeShort(new Date())}`);
  } catch (err) {
    state.pending = true;
    setStatus('Save failed', 'error');
    toast(err.message, 'error');
  } finally {
    state.saving = false;
  }
}

/* ------------------------------------------------------------------ actions */

async function createDocument() {
  try {
    const { document: doc } = await api('/api/documents', { method: 'POST', body: { title: 'Untitled document' } });
    state.tab = 'owned';
    upsertInList(doc);
    renderDocument(doc);
    $('title-input').focus();
    $('title-input').select();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function importAsNewDocument(file) {
  try {
    const { document: doc, imported_as: kind } = await api('/api/import', { method: 'POST', file });
    state.tab = 'owned';
    upsertInList(doc);
    renderDocument(doc);
    toast(`Imported "${file.name}" as a ${kind} document`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function importIntoCurrentDocument(file) {
  if (!state.current) return;
  if (state.pending) await saveNow();
  try {
    const { document: doc } = await api(`/api/documents/${state.current.id}/import`, { method: 'POST', file });
    renderDocument({ ...doc, shares: state.current.shares });
    toast(`Inserted "${file.name}" into this document`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteCurrentDocument() {
  if (!state.current) return;
  const confirmed = window.confirm(`Delete "${state.current.title}"? This cannot be undone.`);
  if (!confirmed) return;
  try {
    await api(`/api/documents/${state.current.id}`, { method: 'DELETE' });
    const id = state.current.id;
    closeDocument();
    removeFromList(id);
    toast('Document deleted');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ------------------------------------------------------------------- shares */

function renderShares(shares) {
  const list = $('share-list');
  list.innerHTML = '';
  if (!shares || shares.length === 0) {
    const li = document.createElement('li');
    li.className = 'list-empty';
    li.textContent = 'Only you can see this document right now.';
    list.appendChild(li);
    return;
  }
  for (const share of shares) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="avatar" style="background:${share.user.color}">${initials(share.user.name)}</span>
      <span class="who"></span>
      <span class="badge role-${share.role}">${share.role}</span>
      <button type="button" class="ghost small">Remove</button>`;
    const who = li.querySelector('.who');
    who.textContent = share.user.name;
    const small = document.createElement('small');
    small.textContent = share.user.email;
    who.appendChild(small);
    li.querySelector('button').addEventListener('click', async () => {
      try {
        const { shares: updated } = await api(
          `/api/documents/${state.current.id}/shares/${share.user.id}`,
          { method: 'DELETE' }
        );
        state.current.shares = updated;
        renderShares(updated);
        toast(`Removed ${share.user.name}`);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    list.appendChild(li);
  }
}

async function openShareDialog() {
  if (!state.current || state.current.role !== 'owner') return;
  $('share-error').hidden = true;
  $('share-email').value = '';
  renderShares(state.current.shares || []);

  try {
    const { users } = await api('/api/users');
    const datalist = $('user-emails');
    datalist.innerHTML = '';
    for (const user of users) {
      const option = document.createElement('option');
      option.value = user.email;
      option.label = user.name;
      datalist.appendChild(option);
    }
  } catch (err) {
    console.warn('Could not load users', err);
  }

  $('share-dialog').showModal();
  $('share-email').focus();
}

async function submitShare() {
  const email = $('share-email').value.trim();
  const role = $('share-role').value;
  const errorNode = $('share-error');
  errorNode.hidden = true;

  if (!email) {
    errorNode.textContent = 'Enter the email of the person you want to share with.';
    errorNode.hidden = false;
    return;
  }

  $('share-submit').disabled = true;
  try {
    const { shares } = await api(`/api/documents/${state.current.id}/shares`, {
      method: 'POST',
      body: { email, role }
    });
    state.current.shares = shares;
    renderShares(shares);
    $('share-email').value = '';
    toast(`Shared with ${email} as ${role}`);
  } catch (err) {
    errorNode.textContent = err.message;
    errorNode.hidden = false;
  } finally {
    $('share-submit').disabled = false;
  }
}

/* ------------------------------------------------------------------- editor */

function initEditor() {
  const editor = $('editor');

  editor.addEventListener('input', scheduleSave);
  editor.addEventListener('blur', () => { if (state.pending) saveNow(); });

  $('title-input').addEventListener('input', scheduleSave);
  $('title-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); editor.focus(); }
  });

  // Keep the text selection while a toolbar button is pressed.
  document.querySelectorAll('#toolbar button[data-cmd]').forEach((button) => {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      if (!state.current || !state.current.can_edit) return;
      document.execCommand(button.dataset.cmd, false, null);
      editor.focus();
      updateToolbarState();
      scheduleSave();
    });
  });

  $('block-select').addEventListener('change', (event) => {
    if (!state.current || !state.current.can_edit) return;
    document.execCommand('formatBlock', false, `<${event.target.value}>`);
    editor.focus();
    scheduleSave();
  });

  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection();
    if (selection && selection.anchorNode && editor.contains(selection.anchorNode)) updateToolbarState();
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (state.pending) saveNow();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.pending) saveNow();
  });

  window.addEventListener('beforeunload', (event) => {
    if (state.pending) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

function updateToolbarState() {
  for (const cmd of ['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList']) {
    const button = document.querySelector(`#toolbar button[data-cmd="${cmd}"]`);
    if (!button) continue;
    let active = false;
    try { active = document.queryCommandState(cmd); } catch { active = false; }
    button.classList.toggle('active', Boolean(active));
  }
  let block = 'p';
  try {
    block = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase();
  } catch { block = 'p'; }
  const select = $('block-select');
  if (['h1', 'h2', 'h3', 'p'].includes(block)) select.value = block;
}

/* -------------------------------------------------------------------- wiring */

function wireEvents() {
  $('login-form').addEventListener('submit', handleLogin);
  $('new-doc').addEventListener('click', createDocument);
  $('logout').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch { /* ignore */ }
    showLogin();
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.tab = tab.dataset.tab;
      renderDocList();
    });
  });

  $('import-doc').addEventListener('click', () => $('file-input-new').click());
  $('file-input-new').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) importAsNewDocument(file);
  });

  $('insert-file-btn').addEventListener('click', () => $('file-input-insert').click());
  $('file-input-insert').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) importIntoCurrentDocument(file);
  });

  $('share-btn').addEventListener('click', openShareDialog);
  $('share-submit').addEventListener('click', submitShare);
  $('share-email').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); submitShare(); }
  });

  $('delete-btn').addEventListener('click', deleteCurrentDocument);
}

async function init() {
  wireEvents();
  initEditor();
  try { document.execCommand('styleWithCSS', false, false); } catch { /* not supported */ }
  await loadMeta();
  try {
    const { user } = await api('/api/me');
    showApp(user);
    await loadDocuments();
    const first = state.docs.owned[0];
    if (first) await openDocument(first.id);
  } catch {
    showLogin();
  }
}

init();
