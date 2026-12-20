/* ==========================================================
   Valley Cross Trailers – photo approval (edit-photos.html)
   Uses the same editing passcode as the calendar editor.
   Approve or delete photos waiting for approval, and fix or
   remove photos already on the website.
   ========================================================== */

(() => {
  const $ = s => document.querySelector(s);
  const KEY = 'vct-passcode';

  let passcode = '';
  try { passcode = sessionStorage.getItem(KEY) || ''; } catch (e) { /* private browsing */ }

  let pending = [];
  let approved = [];
  const blobs = new Map(); // waiting pictures, fetched with the passcode

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };

  const niceDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  function say(id, text, kind) {
    const n = $(id);
    n.textContent = text;
    n.className = 'status' + (kind ? ' status-' + kind : '');
  }

  function api(path, opts = {}) {
    opts.headers = Object.assign({ 'x-edit-passcode': passcode }, opts.headers || {});
    return fetch(path, opts).then(r => {
      if (r.headers.get('content-type') && r.headers.get('content-type').includes('image/')) return r.blob();
      return r.json().catch(() => ({})).then(j => {
        if (!r.ok) {
          const err = new Error(j.error || 'The website did not answer. Check your connection and try again.');
          err.status = r.status;
          throw err;
        }
        return j;
      });
    });
  }

  const post = (path, body) => api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  /* ---------- sign in ---------- */

  function showEditor() {
    $('#signin').hidden = true;
    $('#editor').hidden = false;
    loadAll();
  }

  $('#signinForm').addEventListener('submit', ev => {
    ev.preventDefault();
    passcode = $('#passcode').value.trim();
    if (!passcode) return say('#signinStatus', 'Type the editing passcode.', 'bad');
    say('#signinStatus', 'Checking…');
    api('/api/login', { method: 'POST' })
      .then(() => {
        try { sessionStorage.setItem(KEY, passcode); } catch (e) { /* fine */ }
        say('#signinStatus', '');
        showEditor();
      })
      .catch(err => say('#signinStatus', err.message, 'bad'));
  });

  $('#signout').addEventListener('click', () => {
    try { sessionStorage.removeItem(KEY); } catch (e) { /* fine */ }
    location.reload();
  });

  /* ---------- load ---------- */

  function loadAll(quiet) {
    if (!quiet) say('#status', 'Loading photos…');
    Promise.all([api('/api/photos/pending'), fetch('/api/photos', { cache: 'no-store' }).then(r => r.json())])
      .then(([p, a]) => {
        pending = p.photos || [];
        approved = a.photos || [];
        drawPending();
        drawApproved();
        if (!quiet) say('#status', '');
      })
      .catch(err => {
        if (err.status === 401) { say('#status', 'Your passcode is no longer accepted. Sign in again.', 'bad'); setTimeout(() => $('#signout').click(), 2500); }
        else say('#status', err.message, 'bad');
      });
  }

  /* ---------- waiting for approval ---------- */

  function pendingPicture(id, img) {
    if (blobs.has(id)) { img.src = blobs.get(id); return; }
    api('/api/photos/pending/' + id + '-t.jpg').then(b => {
      const url = URL.createObjectURL(b);
      blobs.set(id, url);
      img.src = url;
    }).catch(() => { img.alt = 'Picture could not load'; });
  }

  function selectedIds() {
    return [...document.querySelectorAll('#pendingList input[type=checkbox]:checked')].map(c => c.value);
  }

  function updateBulk() {
    const n = selectedIds().length;
    $('#approveSel').disabled = !n;
    $('#deleteSel').disabled = !n;
    $('#approveSel').textContent = n ? 'Approve ' + n + ' selected' : 'Approve selected';
    $('#deleteSel').textContent = n ? 'Delete ' + n + ' selected' : 'Delete selected';
  }

  function drawPending() {
    $('#pendingCount').textContent = pending.length ? '(' + pending.length + ')' : '';
    const list = $('#pendingList');
    list.replaceChildren();
    $('#pendingTools').hidden = !pending.length;
    if (!pending.length) {
      list.append(el('p', 'No photos are waiting. New photos people share will show up here.', 'empty-note'));
      return;
    }
    pending.forEach(p => {
      const card = el('div', '', 'review-card');
      const pick = el('label', '', 'review-pick');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.value = p.id;
      cb.setAttribute('aria-label', 'Select photo from ' + p.title + (p.name ? ' by ' + p.name : ''));
      cb.addEventListener('change', updateBulk);
      const img = el('img');
      img.alt = 'Waiting photo from ' + p.title;
      pendingPicture(p.id, img);
      pick.append(cb, img);

      const info = el('div', '', 'review-info');
      info.append(el('strong', p.title), el('span', niceDate(p.date)));
      if (p.name) info.append(el('span', 'From ' + p.name));
      if (p.caption) info.append(el('span', '“' + p.caption + '”', 'review-caption'));
      info.append(el('span', 'Sent ' + new Date(p.uploaded).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), 'review-when'));

      const btns = el('div', '', 'review-btns');
      const big = el('button', 'View larger', 'link-button');
      big.type = 'button';
      big.addEventListener('click', () => {
        api('/api/photos/pending/' + p.id + '.jpg').then(b => {
          const url = URL.createObjectURL(b);
          $('#bigImg').src = url;
          $('#bigImg').alt = 'Waiting photo from ' + p.title;
          $('#big').showModal();
        }).catch(err => say('#status', err.message, 'bad'));
      });
      const ok = el('button', 'Approve', 'btn btn-small');
      ok.type = 'button';
      ok.addEventListener('click', () => act('approve', [p.id]));
      const no = el('button', 'Delete', 'btn btn-small btn-plain');
      no.type = 'button';
      no.addEventListener('click', () => act('delete', [p.id]));
      btns.append(ok, no, big);

      card.append(pick, info, btns);
      list.append(card);
    });
    updateBulk();
  }

  function act(what, ids) {
    if (!ids.length) return;
    if (what === 'delete' && !window.confirm('Delete ' + (ids.length > 1 ? 'these ' + ids.length + ' photos' : 'this photo') + '? This can’t be undone.')) return;
    say('#status', what === 'approve' ? 'Approving…' : 'Deleting…');
    post('/api/photos/' + what, { ids, from: 'pending' })
      .then(() => {
        say('#status', (what === 'approve' ? 'Approved ' : 'Deleted ') + ids.length + ' photo' + (ids.length > 1 ? 's' : '') + '.' + (what === 'approve' ? ' They’re on the Photos page now.' : ''), 'good');
        loadAll(true);
      })
      .catch(err => say('#status', err.message, 'bad'));
  }

  $('#selectAll').addEventListener('change', ev => {
    document.querySelectorAll('#pendingList input[type=checkbox]').forEach(c => { c.checked = ev.target.checked; });
    updateBulk();
  });
  $('#approveSel').addEventListener('click', () => act('approve', selectedIds()));
  $('#deleteSel').addEventListener('click', () => act('delete', selectedIds()));
  $('#bigClose').addEventListener('click', () => $('#big').close());
  $('#big').addEventListener('click', ev => { if (ev.target === $('#big')) $('#big').close(); });

  /* ---------- on the website ---------- */

  function drawApproved() {
    $('#approvedCount').textContent = approved.length ? '(' + approved.length + ')' : '';
    const sel = $('#approvedFilter');
    const keep = sel.value;
    const groups = new Map();
    approved.forEach(p => {
      const k = p.date + '|' + p.title;
      groups.set(k, (groups.get(k) || 0) + 1);
    });
    sel.replaceChildren(new Option('All dances', ''));
    groups.forEach((n, k) => sel.append(new Option(niceDate(k.slice(0, 10)) + ' – ' + k.slice(11) + ' (' + n + ')', k)));
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;

    const list = $('#approvedList');
    list.replaceChildren();
    const shown = sel.value ? approved.filter(p => p.date + '|' + p.title === sel.value) : approved;
    if (!shown.length) {
      list.append(el('p', 'No photos on the website yet.', 'empty-note'));
      return;
    }
    shown.forEach(p => {
      const card = el('div', '', 'review-card');
      const img = el('img', '', 'review-thumb');
      img.src = '/photos/' + p.id + '-t.jpg';
      img.alt = 'Photo from ' + p.title;
      img.loading = 'lazy';

      const form = el('form', '', 'review-edit');
      const field = (label, name, value, type) => {
        const w = el('label', '', 'mini-field');
        w.append(el('span', label));
        const i = el('input');
        i.name = name;
        i.type = type || 'text';
        i.value = value || '';
        w.append(i);
        return w;
      };
      form.append(field('Event', 'title', p.title), field('Date', 'date', p.date, 'date'), field('Caption', 'caption', p.caption), field('Photo by', 'name', p.name));

      const btns = el('div', '', 'review-btns');
      const save = el('button', 'Save changes', 'btn btn-small');
      save.type = 'submit';
      const del = el('button', 'Remove from website', 'btn btn-small btn-plain');
      del.type = 'button';
      del.addEventListener('click', () => {
        if (!window.confirm('Remove this photo from the website? This can’t be undone.')) return;
        say('#approvedStatus', 'Removing…');
        post('/api/photos/delete', { ids: [p.id], from: 'approved' })
          .then(() => { say('#approvedStatus', 'Removed the photo.', 'good'); loadAll(true); })
          .catch(err => say('#approvedStatus', err.message, 'bad'));
      });
      btns.append(save, del);
      form.append(btns);
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const f = form.elements;
        say('#approvedStatus', 'Saving…');
        post('/api/photos/update', { id: p.id, title: f.title.value, date: f.date.value, caption: f.caption.value, name: f.name.value })
          .then(() => { say('#approvedStatus', 'Saved.', 'good'); loadAll(true); })
          .catch(err => say('#approvedStatus', err.message, 'bad'));
      });

      card.append(img, form);
      list.append(card);
    });
  }

  $('#approvedFilter').addEventListener('change', drawApproved);

  if (passcode) {
    api('/api/login', { method: 'POST' }).then(showEditor).catch(() => {
      try { sessionStorage.removeItem(KEY); } catch (e) { /* fine */ }
    });
  }
})();
