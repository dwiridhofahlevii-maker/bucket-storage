'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const state = { buckets: [], bucket: null, path: '', readOnly: false, query: '', searchAll: false };

  // ---------- util ----------
  const fmtSize = (n) => {
    if (n < 1024) return `${n} B`;
    const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; let v = n;
    do { v /= 1024; i += 1; } while (v >= 1024 && i < u.length - 1);
    return `${v.toFixed(v >= 10 ? 0 : 1)} ${u[i]}`;
  };
  const fmtDate = (iso) => new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    kids.flat().forEach((c) => n.append(c));
    return n;
  };
  const toast = (msg, type = 'ok') => {
    const t = el('div', { class: `toast ${type}`, text: msg }); $('toasts').append(t);
    setTimeout(() => t.remove(), 4200);
  };
  async function api(url, opts = {}) {
    const res = await fetch(url, { headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined, ...opts, body: opts.body instanceof FormData ? opts.body : (opts.body ? JSON.stringify(opts.body) : undefined) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Permintaan gagal (${res.status})`);
    return data;
  }
  const encPath = (p) => encodeURIComponent(p);

  // ---------- dialog ----------
  function askInput({ title, hint, placeholder, value = '' }) {
    return new Promise((resolve) => {
      const dlg = $('dlgInput'); const f = $('dlgInputField');
      $('dlgInputTitle').textContent = title; $('dlgInputHint').textContent = hint || ''; $('dlgInputError').textContent = '';
      f.value = value; f.placeholder = placeholder || ''; let done = false;
      const finish = (v) => { if (done) return; done = true; dlg.close(); resolve(v); };
      $('dlgInputForm').onsubmit = (e) => { e.preventDefault(); finish(f.value.trim()); };
      $('dlgInputCancel').onclick = () => finish(null);
      dlg.oncancel = () => finish(null);
      dlg.showModal(); f.focus();
    });
  }
  function askConfirm({ title, text, okLabel = 'Hapus' }) {
    return new Promise((resolve) => {
      const dlg = $('dlgConfirm'); let done = false;
      $('dlgConfirmTitle').textContent = title; $('dlgConfirmText').textContent = text; $('dlgConfirmOk').textContent = okLabel;
      const finish = (v) => { if (done) return; done = true; dlg.close(); resolve(v); };
      dlg.querySelector('form').onsubmit = (e) => { e.preventDefault(); finish(true); };
      $('dlgConfirmCancel').onclick = () => finish(false);
      dlg.oncancel = () => finish(false);
      dlg.showModal();
    });
  }

  // ---------- icon ----------
  const folderIcon = () => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'folder-ic'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z'); p.setAttribute('fill', 'currentColor');
    s.append(p); return s;
  };
  const fileBadge = (ext) => el('span', { class: `badge ${ext}`, text: ext.toUpperCase() });

  // ---------- routing (hash) ----------
  function parseHash() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    if (!h) return { bucket: null, path: '' };
    const parts = h.split('/').filter(Boolean);
    return { bucket: parts[0] || null, path: parts.slice(1).join('/') };
  }
  function go(bucket, path = '') {
    const h = bucket ? `#/${[bucket, ...path.split('/').filter(Boolean)].map(encodeURIComponent).join('/')}` : '#/';
    if (location.hash === h) render(); else location.hash = h;
  }

  // ---------- data ----------
  async function loadBuckets() {
    const data = await api('/api/buckets');
    state.buckets = data.buckets;
    $('usage').textContent = `Total terpakai: ${fmtSize(data.totalSize)} di ${data.bucketCount} bucket`;
    const nav = $('bucketList'); nav.replaceChildren();
    if (!data.buckets.length) nav.append(el('div', { class: 'empty-side', text: 'Belum ada bucket. Klik "Buat bucket".' }));
    data.buckets.forEach((b) => nav.append(el('button', { class: `bucket-item${b.name === state.bucket ? ' active' : ''}`, type: 'button', 'data-bucket': b.name, onclick: () => { clearSearch(); go(b.name); } },
      el('span', { text: b.name }), el('span', { class: 'count', text: String(b.fileCount) }))));
  }

  async function render() {
    const { bucket, path } = parseHash();
    state.bucket = bucket; state.path = path;
    await loadBuckets();
    const has = state.buckets.some((b) => b.name === bucket);
    if (bucket && !has) { toast(`Bucket "${bucket}" tidak ditemukan.`, 'err'); return go(state.buckets[0] ? state.buckets[0].name : null); }
    if (!bucket && state.buckets.length) return go(state.buckets[0].name);
    updateChrome();
    if (!bucket) { $('content').replaceChildren(el('div', { class: 'empty', text: 'Buat bucket pertama Anda untuk mulai menyimpan file.' })); $('crumbs').replaceChildren(); return; }
    if (state.query) return runSearch();
    try {
      const data = await api(`/api/buckets/${encodeURIComponent(bucket)}/objects?path=${encPath(path)}`);
      renderCrumbs(); renderObjects(data);
    } catch (e) { toast(e.message, 'err'); if (path) go(bucket); }
  }

  function updateChrome() {
    const b = state.bucket;
    $('bucketTitle').textContent = b || 'Pilih bucket';
    $('dzTarget').textContent = b ? `${b}/${state.path ? `${state.path}/` : ''}` : '-';
    const w = !state.readOnly;
    $('btnNewBucket').classList.toggle('hidden', !w);
    ['btnNewFolder', 'btnUpload', 'btnDeleteBucket'].forEach((id) => { $(id).classList.toggle('hidden', !b || !w); });
    $('dropzone').classList.toggle('hidden', !b || !w);
    $('searchInput').disabled = !state.buckets.length;
    $('scopeBox').hidden = !state.query && !$('searchInput').value;
  }

  function renderCrumbs() {
    const c = $('crumbs'); c.replaceChildren();
    const segs = state.path.split('/').filter(Boolean);
    c.append(segs.length ? el('button', { type: 'button', text: state.bucket, onclick: () => go(state.bucket) }) : el('span', { class: 'cur', text: state.bucket }));
    segs.forEach((s, i) => {
      c.append(el('span', { text: '/' }));
      const target = segs.slice(0, i + 1).join('/');
      c.append(i === segs.length - 1 ? el('span', { class: 'cur', text: s }) : el('button', { type: 'button', text: s, onclick: () => go(state.bucket, target) }));
    });
  }

  function renderObjects(data) {
    const box = $('content'); box.replaceChildren();
    if (!data.folders.length && !data.files.length) {
      box.append(el('div', { class: 'empty', text: state.readOnly ? 'Folder ini kosong.' : 'Folder ini kosong. Unggah file atau buat folder baru.' })); return;
    }
    const tbody = el('tbody');
    data.folders.forEach((f) => {
      const row = el('tr', { 'data-folder': f.path },
        el('td', {}, el('div', { class: 'name-cell' }, folderIcon(), el('button', { class: 'name-btn', type: 'button', text: f.name, onclick: () => go(state.bucket, f.path) }))),
        el('td', { class: 'muted', text: `${f.itemCount} item` }), el('td', { class: 'muted', text: fmtDate(f.modifiedAt) }),
        el('td', {}, el('div', { class: 'row-actions' }, state.readOnly ? '' : el('button', { class: 'btn small danger-outline', type: 'button', text: 'Hapus', onclick: () => removeObject(f.path, f.name, true) }))));
      row.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); row.classList.add('drop-target'); });
      row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
      row.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); row.classList.remove('drop-target'); $('mainArea').classList.remove('dragging'); upload([...e.dataTransfer.files], f.path); });
      tbody.append(row);
    });
    data.files.forEach((f) => tbody.append(fileRow(f, state.bucket, false)));
    box.append(el('table', { class: 'list' }, el('thead', {}, el('tr', {}, ...['Nama', 'Ukuran', 'Diubah', ''].map((h) => el('th', { text: h })))), tbody));
  }

  function fileRow(f, bucket, withPath) {
    const actions = el('div', { class: 'row-actions' },
      el('a', { class: 'btn small', href: `${f.url}?download=1`, text: 'Unduh' }),
      el('button', { class: 'btn small', type: 'button', text: 'Salin tautan', onclick: () => copyLink(f.url) }),
      state.readOnly ? '' : el('button', { class: 'btn small danger-outline', type: 'button', text: 'Hapus', onclick: () => removeObject(f.path, f.name, false, bucket) }));
    return el('tr', { 'data-file': f.path },
      el('td', {}, el('div', { class: 'name-cell' }, fileBadge(f.ext), el('div', {}, el('a', { class: 'name-link', href: f.url, target: '_blank', rel: 'noopener', text: f.name }), withPath ? el('div', { class: 'path', text: `${bucket}/${f.path}` }) : ''))),
      el('td', { class: 'muted', text: fmtSize(f.size) }), el('td', { class: 'muted', text: fmtDate(f.modifiedAt) }), el('td', {}, actions));
  }

  async function copyLink(url) {
    const full = location.origin + url;
    try { await navigator.clipboard.writeText(full); toast('Tautan publik disalin.'); } catch { toast(full); }
  }

  // ---------- aksi ----------
  async function removeObject(path, name, isFolder, bucket = state.bucket) {
    const ok = await askConfirm({ title: isFolder ? 'Hapus folder?' : 'Hapus file?', text: `"${name}" ${isFolder ? 'beserta seluruh isinya ' : ''}akan dihapus permanen.` });
    if (!ok) return;
    try { await api(`/api/buckets/${encodeURIComponent(bucket)}/objects?path=${encPath(path)}`, { method: 'DELETE' }); toast(`"${name}" dihapus.`); render(); }
    catch (e) { toast(e.message, 'err'); }
  }

  async function newBucket() {
    const name = await askInput({ title: 'Buat bucket baru', hint: 'Huruf kecil, angka, dan tanda hubung (-). Contoh: bucket-akademik', placeholder: 'nama-bucket' });
    if (!name) return;
    try { await api('/api/buckets', { method: 'POST', body: { name } }); toast(`Bucket "${name}" dibuat.`); go(name); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function deleteBucket() {
    const ok = await askConfirm({ title: 'Hapus bucket?', text: `Bucket "${state.bucket}" beserta seluruh folder dan file di dalamnya akan dihapus permanen.` });
    if (!ok) return;
    try { await api(`/api/buckets/${encodeURIComponent(state.bucket)}`, { method: 'DELETE' }); toast(`Bucket "${state.bucket}" dihapus.`); go(null); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function newFolder() {
    const name = await askInput({ title: 'Folder baru', hint: `Dibuat di ${state.bucket}/${state.path ? `${state.path}/` : ''}`, placeholder: 'Nama_Folder' });
    if (!name) return;
    try { await api(`/api/buckets/${encodeURIComponent(state.bucket)}/folders`, { method: 'POST', body: { path: state.path, name } }); toast(`Folder "${name}" dibuat.`); render(); }
    catch (e) { toast(e.message, 'err'); }
  }

  async function upload(files, targetPath = state.path) {
    if (!state.bucket || !files.length) return;
    const fd = new FormData(); files.forEach((f) => fd.append('files', f));
    toast(`Mengunggah ${files.length} file...`);
    try {
      const res = await api(`/api/buckets/${encodeURIComponent(state.bucket)}/upload?path=${encPath(targetPath)}`, { method: 'POST', body: fd });
      toast(`${res.uploaded.length} file berhasil diunggah.`);
      res.rejected.forEach((r) => toast(`${r.name}: ${r.reason}`, 'err'));
      render();
    } catch (e) { toast(e.message, 'err'); }
  }

  // ---------- pencarian ----------
  let timer = null;
  function clearSearch() { state.query = ''; $('searchInput').value = ''; $('scopeBox').hidden = true; }
  async function runSearch() {
    const q = state.query; const bucketParam = state.searchAll ? '' : `&bucket=${encodeURIComponent(state.bucket)}`;
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q)}${bucketParam}`);
      renderCrumbs(); renderResults(data);
    } catch (e) { toast(e.message, 'err'); }
  }
  function highlight(text, q) {
    const frag = document.createDocumentFragment(); const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) { frag.append(text); return frag; }
    const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
    text.split(re).forEach((part, i) => frag.append(i % 2 ? el('mark', { text: part }) : part));
    return frag;
  }
  function renderResults(data) {
    const box = $('content'); box.replaceChildren();
    const where = data.bucket ? `di ${data.bucket}` : 'di semua bucket';
    box.append(el('div', { class: 'result-head' }, 'Hasil pencarian untuk ', el('b', { text: `"${data.query}"` }), ` ${where}: `, el('b', { text: `${data.count} ditemukan` })));
    if (!data.count) { box.append(el('div', { class: 'empty', text: 'Tidak ada file atau folder yang cocok dengan kata kunci.' })); return; }
    const tbody = el('tbody');
    data.results.forEach((r) => {
      if (r.type === 'file') {
        const row = fileRow(r, r.bucket, true);
        const link = row.querySelector('a.name-link'); link.replaceChildren(highlight(r.name, data.query));
        tbody.append(row);
      } else {
        tbody.append(el('tr', { 'data-folder': r.path },
          el('td', {}, el('div', { class: 'name-cell' }, folderIcon(), el('div', {}, el('button', { class: 'name-btn', type: 'button', onclick: () => { clearSearch(); go(r.bucket, r.path); } }, highlight(r.name, data.query)), el('div', { class: 'path', text: `${r.bucket}/${r.path}` })))),
          el('td', { class: 'muted', text: 'Folder' }), el('td', { class: 'muted', text: '' }), el('td', {})));
      }
    });
    box.append(el('table', { class: 'list' }, el('thead', {}, el('tr', {}, ...['Nama', 'Ukuran', 'Diubah', ''].map((h) => el('th', { text: h })))), tbody));
  }
  function onSearchInput() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.query = $('searchInput').value.trim(); $('scopeBox').hidden = !$('searchInput').value;
      if (state.query) runSearch(); else render();
    }, 250);
  }

  // ---------- init ----------
  function bind() {
    $('btnNewBucket').onclick = newBucket; $('btnDeleteBucket').onclick = deleteBucket; $('btnNewFolder').onclick = newFolder;
    $('btnUpload').onclick = () => $('fileInput').click();
    $('fileInput').onchange = (e) => { upload([...e.target.files]); e.target.value = ''; };
    $('searchInput').addEventListener('input', onSearchInput);
    $('searchInput').addEventListener('keydown', (e) => { if (e.key === 'Escape') { clearSearch(); render(); } });
    $('searchAll').onchange = (e) => { state.searchAll = e.target.checked; if (state.query) runSearch(); };
    const main = $('mainArea'); let depth = 0;
    main.addEventListener('dragenter', (e) => { if (!state.bucket || state.readOnly) return; e.preventDefault(); depth += 1; $('dropzone').classList.add('dragging'); });
    main.addEventListener('dragover', (e) => { if (!state.bucket || state.readOnly) return; e.preventDefault(); });
    main.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('dropzone').classList.remove('dragging'); });
    main.addEventListener('drop', (e) => { if (!state.bucket || state.readOnly) return; e.preventDefault(); depth = 0; $('dropzone').classList.remove('dragging'); upload([...e.dataTransfer.files]); });
    window.addEventListener('hashchange', () => { if (state.query) clearSearch(); render(); });
  }
  (async () => {
    bind();
    try { const cfg = await api('/api/config'); state.readOnly = cfg.readOnly; } catch { /* abaikan */ }
    render();
  })();
})();
