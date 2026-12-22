/* ==========================================================
   Valley Cross Trailers – calendar editor (edit.html)
   Signs in with the club's editing passcode, then adds,
   changes, copies and deletes events. Every change is saved
   to the website right away.
   ========================================================== */

(() => {
  const $ = s => document.querySelector(s);
  const KEY = 'vct-passcode';

  let passcode = '';
  try { passcode = sessionStorage.getItem(KEY) || ''; } catch (e) { /* private browsing */ }

  let version = 0;
  let events = [];
  let editing = -1; // index in events, or -1 for a new event

  const signin = $('#signin');
  const editor = $('#editor');
  const form = $('#eventForm');
  const status = $('#status');
  const formStatus = $('#formStatus');

  function say(el, text, kind) {
    el.textContent = text;
    el.className = 'status' + (kind ? ' status-' + kind : '');
  }

  function api(path, opts = {}) {
    opts.headers = Object.assign({ 'x-edit-passcode': passcode }, opts.headers || {});
    return fetch(path, opts).then(r => r.json().catch(() => ({})).then(j => {
      if (!r.ok) {
        const err = new Error(j.error || 'The website did not answer. Check your connection and try again.');
        err.status = r.status;
        err.conflict = j.conflict;
        throw err;
      }
      return j;
    }));
  }

  function todayISO() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  }

  function niceDate(iso) {
    return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function lastDay(e) {
    if (e.repeat !== 'weekly' || !e.count) return e.date;
    const d = new Date(e.date + 'T12:00:00');
    d.setDate(d.getDate() + (e.count - 1) * 7);
    return d.toISOString().slice(0, 10);
  }

  /* ---------- sign in ---------- */

  function showEditor() {
    signin.hidden = true;
    editor.hidden = false;
    load();
  }

  $('#signinForm').addEventListener('submit', ev => {
    ev.preventDefault();
    passcode = $('#passcode').value.trim();
    if (!passcode) return say($('#signinStatus'), 'Type the editing passcode.', 'bad');
    say($('#signinStatus'), 'Checking…');
    api('/api/login', { method: 'POST' })
      .then(() => {
        try { sessionStorage.setItem(KEY, passcode); } catch (e) { /* fine */ }
        say($('#signinStatus'), '');
        showEditor();
      })
      .catch(err => say($('#signinStatus'), err.message, 'bad'));
  });

  $('#signout').addEventListener('click', () => {
    passcode = '';
    try { sessionStorage.removeItem(KEY); } catch (e) { /* fine */ }
    location.reload();
  });

  /* ---------- the list ---------- */

  function load() {
    say(status, 'Loading the calendar…');
    fetch('/api/events', { cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        version = d.version;
        events = d.events || [];
        draw();
        say(status, '');
      })
      .catch(() => say(status, 'The calendar could not load. Refresh the page to try again.', 'bad'));
  }

  function draw() {
    const list = $('#eventList');
    const showPast = $('#showPast').checked;
    const t = todayISO();
    const rows = events
      .map((e, i) => ({ e, i }))
      .filter(x => showPast || lastDay(x.e) >= t);

    list.replaceChildren();

    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'empty-note';
      p.textContent = 'No upcoming events yet. Use “Add a club dance” or “Add lessons” to put one on the calendar.';
      list.append(p);
      return;
    }

    rows.forEach(({ e, i }) => {
      const row = document.createElement('div');
      row.className = 'edit-row edit-' + e.type + (lastDay(e) < t ? ' is-past' : '');

      const when = document.createElement('div');
      when.className = 'edit-when';
      when.textContent = niceDate(e.date);

      const what = document.createElement('div');
      what.className = 'edit-what';
      const name = document.createElement('strong');
      name.textContent = e.title;
      const kind = document.createElement('span');
      kind.textContent = (e.type === 'dance' ? 'Club dance' : 'Lessons') +
        (e.repeat === 'weekly' ? ', every week for ' + e.count + ' weeks' : '') +
        (e.flyer ? ' • has a flyer' : '');
      what.append(name, kind);

      const btns = document.createElement('div');
      btns.className = 'edit-btns';
      [['Edit', () => open(i)], ['Copy', () => open(i, true)], ['Delete', () => remove(i)]].forEach(([label, fn]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-small' + (label === 'Edit' ? '' : ' btn-plain');
        b.textContent = label;
        b.setAttribute('aria-label', label + ' ' + e.title + ' on ' + niceDate(e.date));
        b.addEventListener('click', fn);
        btns.append(b);
      });

      row.append(when, what, btns);
      list.append(row);
    });
  }

  $('#showPast').addEventListener('change', draw);

  /* ---------- saving ---------- */

  function saveAll(next, done) {
    return api('/api/events', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version, events: next })
    }).then(d => {
      version = d.version;
      events = d.events;
      draw();
      say(status, done, 'good');
    }).catch(err => {
      if (err.status === 401) {
        say(status, 'Your passcode is no longer accepted. Sign in again.', 'bad');
        setTimeout(() => $('#signout').click(), 2500);
      } else if (err.conflict) {
        say(status, err.message, 'bad');
        setTimeout(load, 2500);
      }
      throw err;
    });
  }

  function remove(i) {
    const e = events[i];
    if (!window.confirm('Delete “' + e.title + '” on ' + niceDate(e.date) + '? It will disappear from the website.')) return;
    const next = events.filter((_, k) => k !== i);
    say(status, 'Deleting…');
    saveAll(next, 'Deleted “' + e.title + '”.').catch(err => say(status, err.message, 'bad'));
  }

  /* ---------- the event form ---------- */

  const F = name => form.elements[name];
  const TEXT = ['title', 'date', 'time', 'location', 'admission', 'dancing', 'caller', 'cuer', 'description'];

  /* each detail from the most recent event of this kind that has it */
  function latest(type) {
    const out = {};
    events.filter(e => e.type === type).forEach(e => {
      ['title', 'time', 'location', 'admission', 'dancing', 'caller', 'cuer', 'count'].forEach(k => { if (e[k]) out[k] = e[k]; });
    });
    return out;
  }

  function setType(type) {
    form.dataset.type = type;
    F('type').value = type;
    const radio = form.querySelector('input[name="kind"][value="' + type + '"]');
    if (radio) radio.checked = true;
    $('#weeksRow').hidden = type !== 'lesson';
  }

  function open(i, copy) {
    const src = i >= 0 ? events[i] : {};
    editing = copy ? -1 : i;
    form.reset();
    TEXT.forEach(k => { F(k).value = src[k] || ''; });
    if (copy) F('date').value = '';
    F('weeks').value = src.repeat === 'weekly' ? src.count : 1;
    setType(src.type || 'dance');
    setFile('flyer', src.flyer);
    setFile('pdf', src.pdf);
    $('#formTitle').textContent = copy ? 'Copy of ' + src.title : (i >= 0 ? 'Change ' + src.title : 'New event');
    say(formStatus, copy ? 'Pick the new date, check the details, then save.' : '');
    show();
  }

  function openNew(type) {
    const base = latest(type);
    editing = -1;
    form.reset();
    TEXT.forEach(k => { F(k).value = ''; });
    ['time', 'location', 'admission', 'dancing', 'caller', 'cuer'].forEach(k => { F(k).value = base[k] || ''; });
    if (!F('location').value) F('location').value = 'Western Dance Center';
    F('weeks').value = type === 'lesson' ? (base.count || 12) : 1;
    setType(type);
    setFile('flyer', '');
    setFile('pdf', '');
    $('#formTitle').textContent = type === 'dance' ? 'New club dance' : 'New lessons';
    say(formStatus, base.title ? 'Time, cost and caller are filled in from the last ' + (type === 'dance' ? 'dance' : 'class') + '. Change anything that’s different.' : '');
    show();
  }

  function show() {
    $('#formPanel').hidden = false;
    $('#formPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    F('title').focus({ preventScroll: true });
  }

  function hide() {
    $('#formPanel').hidden = true;
    editing = -1;
  }

  /* The flyer picture and the PDF each have a slot that shows the file the event has now,
     with a button to remove it, and the file just picked, with a button to un-pick it. */
  const NAMES = { flyer: 'flyer picture', pdf: 'PDF' };

  function button(text, fn, plain) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-small' + (plain ? ' btn-plain' : '');
    b.textContent = text;
    b.addEventListener('click', fn);
    return b;
  }

  function drawSlot(k) {
    const box = $('#' + k + 'Now');
    const input = F(k + 'File');
    const path = box.dataset.path || '';
    const removed = box.dataset.removed === 'yes';
    const picked = input.files && input.files[0];
    box.replaceChildren();

    if (picked) {
      const p = document.createElement('p');
      p.textContent = 'New ' + NAMES[k] + ': ' + picked.name + (path && !removed ? ' (replaces the current one when you save)' : '');
      box.append(p, button('Don’t use this file', () => { input.value = ''; drawSlot(k); }, true));
      box.hidden = false;
      return;
    }

    if (!path) { box.hidden = true; return; }
    box.hidden = false;

    if (removed) {
      const p = document.createElement('p');
      p.className = 'status-bad';
      p.textContent = 'The ' + NAMES[k] + ' will be removed when you save.';
      box.append(p, button('Undo', () => { box.dataset.removed = ''; drawSlot(k); }, true));
      return;
    }

    const a = document.createElement('a');
    a.href = encodeURI(path);
    a.target = '_blank';
    a.rel = 'noopener';
    if (k === 'flyer') {
      const img = document.createElement('img');
      img.src = encodeURI(path);
      img.alt = 'Current flyer';
      img.className = 'file-thumb';
      a.append(img);
    } else {
      a.textContent = 'Open the current PDF';
    }
    box.append(a, button('Remove ' + (k === 'flyer' ? 'flyer' : 'PDF'), () => { box.dataset.removed = 'yes'; drawSlot(k); }));
  }

  function setFile(k, path) {
    const box = $('#' + k + 'Now');
    box.dataset.path = path || '';
    box.dataset.removed = '';
    F(k + 'File').value = '';
    drawSlot(k);
  }

  ['flyer', 'pdf'].forEach(k => F(k + 'File').addEventListener('change', () => drawSlot(k)));

  /* Flyer pictures are shrunk to 1600 pixels tall before upload, so pages stay quick on phones.
     The PDF is kept as it is, for printing. */
  function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file).then(bmp => {
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(res => c.toBlob(b => res(b && b.size < file.size
        ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
        : file), 'image/jpeg', 0.85));
    }).catch(() => file);
  }

  function uploadFile(input) {
    const picked = input.files && input.files[0];
    if (!picked) return Promise.resolve('');
    return shrink(picked).then(file => {
      if (file.size > 7 * 1024 * 1024) throw new Error('“' + picked.name + '” is over 7 MB. Try a smaller file.');
      const fd = new FormData();
      fd.append('file', file);
      return api('/api/files', { method: 'POST', body: fd }).then(d => d.path);
    });
  }

  $('#addDance').addEventListener('click', () => openNew('dance'));
  $('#addLesson').addEventListener('click', () => openNew('lesson'));
  $('#cancel').addEventListener('click', hide);
  form.querySelectorAll('input[name="kind"]').forEach(r => r.addEventListener('change', () => setType(r.value)));

  form.addEventListener('submit', ev => {
    ev.preventDefault();
    const e = {};
    TEXT.forEach(k => { const v = F(k).value.trim(); if (v) e[k] = v; });
    e.type = F('type').value;

    if (!e.title) return say(formStatus, 'Give the event a name, like “Black & White Ball”.', 'bad');
    if (!e.date) return say(formStatus, 'Choose the date.', 'bad');

    const weeks = parseInt(F('weeks').value, 10) || 1;
    if (e.type === 'lesson' && weeks > 1) { e.repeat = 'weekly'; e.count = weeks; }

    const btn = $('#saveBtn');
    btn.disabled = true;
    say(formStatus, 'Saving…');

    const keep = k => $('#' + k + 'Now').dataset.removed === 'yes' ? '' : ($('#' + k + 'Now').dataset.path || '');

    Promise.all([uploadFile(F('flyerFile')), uploadFile(F('pdfFile'))])
      .then(([flyer, pdf]) => {
        const f = flyer || keep('flyer');
        const p = pdf || keep('pdf');
        if (f) e.flyer = f;
        if (p) e.pdf = p;
        const next = events.slice();
        if (editing >= 0) next[editing] = e; else next.push(e);
        return saveAll(next, 'Saved “' + e.title + '”. It’s on the website now.');
      })
      .then(() => { hide(); say(formStatus, ''); })
      .catch(err => say(formStatus, err.message, 'bad'))
      .finally(() => { btn.disabled = false; });
  });

  if (passcode) {
    api('/api/login', { method: 'POST' }).then(showEditor).catch(() => {
      try { sessionStorage.removeItem(KEY); } catch (e) { /* fine */ }
    });
  }
})();
