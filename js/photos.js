/* ==========================================================
   Valley Cross Trailers – Photos page
   Shows approved dance photos by dance, with a full-screen
   viewer and slideshow, and lets visitors share photos.
   Shared photos wait for an officer's approval.
   ========================================================== */

/* The public "site key" from the club's Cloudflare Turnstile widget. */
const TURNSTILE_SITE_KEY = '0x4AAAAAAG4eWygsUFCS5boj';

(() => {
  const $ = s => document.querySelector(s);
  const SLIDE_SECONDS = 5;
  const MAX_FILES = 12;

  let all = [];        // approved photos, newest dance first
  let shown = [];      // photos for the chosen dance
  let current = 0;
  let timer = null;

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };

  const niceDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const keyOf = p => p.date + '|' + p.title;

  /* ---------- gallery ---------- */

  function groups() {
    const map = new Map();
    all.forEach(p => {
      const k = keyOf(p);
      if (!map.has(k)) map.set(k, { key: k, date: p.date, title: p.title, count: 0 });
      map.get(k).count++;
    });
    return [...map.values()];
  }

  function fillPicker() {
    const sel = $('#danceSelect');
    const want = new URLSearchParams(location.search).get('dance');
    sel.replaceChildren(new Option('All photos (' + all.length + ')', ''));
    groups().forEach(g => sel.append(new Option(niceDate(g.date) + ' – ' + g.title + ' (' + g.count + ')', g.key)));
    if (want && [...sel.options].some(o => o.value === want)) sel.value = want;
  }

  function drawGrid() {
    const key = $('#danceSelect').value;
    shown = key ? all.filter(p => keyOf(p) === key) : all.slice();
    const grid = $('#photoGrid');
    grid.replaceChildren();
    $('#playBtn').disabled = !shown.length;

    if (!shown.length) {
      const p = el('p', all.length ? 'No photos for this dance yet.' : 'No photos yet. Took some at a dance? Be the first to share them!', 'empty-note');
      grid.append(p);
      return;
    }

    let lastKey = '';
    shown.forEach((p, i) => {
      if (!key && keyOf(p) !== lastKey) {
        lastKey = keyOf(p);
        grid.append(el('h3', p.title + ', ' + niceDate(p.date), 'photo-group'));
      }
      const b = el('button', '', 'photo-tile');
      b.type = 'button';
      b.setAttribute('aria-label', 'Open photo ' + (i + 1) + ' of ' + shown.length + (p.caption ? ': ' + p.caption : ''));
      const img = el('img');
      img.src = '/photos/' + p.id + '-t.jpg';
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      b.append(img);
      b.addEventListener('click', () => open(i, false));
      grid.append(b);
    });
  }

  $('#danceSelect').addEventListener('change', () => {
    const v = $('#danceSelect').value;
    const url = new URL(location.href);
    if (v) url.searchParams.set('dance', v); else url.searchParams.delete('dance');
    history.replaceState(null, '', url);
    drawGrid();
  });

  fetch('/api/photos', { cache: 'no-store' })
    .then(r => { if (!r.ok) throw new Error(); return r.json(); })
    .then(d => { all = d.photos || []; fillPicker(); drawGrid(); startHero(); })
    .catch(() => {
      $('#photoGrid').replaceChildren(el('p', 'The photos could not load. Refresh the page to try again.', 'empty-note'));
    });

  /* ---------- viewer and slideshow ---------- */

  const viewer = $('#viewer');
  const big = $('#viewerImg');

  function show(i) {
    current = (i + shown.length) % shown.length;
    const p = shown[current];
    big.src = '/photos/' + p.id + '.jpg';
    big.alt = p.caption || ('Photo from ' + p.title);
    $('#viewerCaption').textContent = [p.caption, p.name ? 'Photo by ' + p.name : ''].filter(Boolean).join(' • ');
    $('#viewerWhere').textContent = p.title + ', ' + niceDate(p.date) + '  ·  ' + (current + 1) + ' of ' + shown.length;
    const next = shown[(current + 1) % shown.length];
    if (next) new Image().src = '/photos/' + next.id + '.jpg';
  }

  function setPlaying(on) {
    clearInterval(timer);
    timer = on ? setInterval(() => show(current + 1), SLIDE_SECONDS * 1000) : null;
    const b = $('#viewerPlay');
    b.textContent = on ? 'Pause' : 'Play';
    b.setAttribute('aria-pressed', String(on));
  }

  function open(i, play) {
    if (!shown.length) return;
    show(i);
    if (!viewer.open) viewer.showModal();
    setPlaying(play);
    if (play && viewer.requestFullscreen && !document.fullscreenElement) {
      viewer.requestFullscreen().catch(() => { /* fine without full screen */ });
    }
  }

  function closeViewer() {
    setPlaying(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (viewer.open) viewer.close();
  }

  $('#playBtn').addEventListener('click', () => open(0, true));
  $('#viewerPrev').addEventListener('click', () => { show(current - 1); if (timer) setPlaying(true); });
  $('#viewerNext').addEventListener('click', () => { show(current + 1); if (timer) setPlaying(true); });
  $('#viewerPlay').addEventListener('click', () => setPlaying(!timer));
  $('#viewerClose').addEventListener('click', closeViewer);
  viewer.addEventListener('close', () => setPlaying(false));
  viewer.addEventListener('click', ev => { if (ev.target === viewer) closeViewer(); });
  viewer.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowRight') { show(current + 1); if (timer) setPlaying(true); }
    if (ev.key === 'ArrowLeft') { show(current - 1); if (timer) setPlaying(true); }
    if (ev.key === ' ' && ev.target.tagName !== 'BUTTON') { ev.preventDefault(); setPlaying(!timer); }
  });

  /* swipe on phones */
  let startX = null;
  big.addEventListener('touchstart', ev => { startX = ev.touches[0].clientX; }, { passive: true });
  big.addEventListener('touchend', ev => {
    if (startX === null) return;
    const dx = ev.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) { show(current + (dx < 0 ? 1 : -1)); if (timer) setPlaying(true); }
    startX = null;
  });


  /* ---------- slideshow beside the page title ---------- */

  const HERO_SECONDS = 5;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let heroList = [];
  let heroAt = 0;
  let heroTimer = null;
  let heroFront = 'A';
  let heroPaused = calm;

  function heroShowPhoto(i, instant) {
    heroAt = (i + heroList.length) % heroList.length;
    const p = heroList[heroAt];
    const front = $('#hero' + heroFront);
    const back = $('#hero' + (heroFront === 'A' ? 'B' : 'A'));
    const fg = back.querySelector('.fg');
    const bg = back.querySelector('.bg');
    const src = '/photos/' + p.id + '.jpg';
    let done = false;
    const swap = () => {
      if (done) return;
      done = true;
      fg.alt = p.caption || ('Photo from ' + p.title);
      back.classList.add('on');
      front.classList.remove('on');
      heroFront = heroFront === 'A' ? 'B' : 'A';
      $('#heroCaption').textContent = p.title + ', ' + niceDate(p.date) + (p.caption ? ' – ' + p.caption : '');
    };
    fg.onload = swap;
    fg.src = src;
    bg.src = src;
    if (fg.complete && fg.naturalWidth) swap();
    if (instant) front.classList.remove('on');
    const next = heroList[(heroAt + 1) % heroList.length];
    if (next) new Image().src = '/photos/' + next.id + '.jpg';
  }

  function heroPlay(on) {
    clearInterval(heroTimer);
    heroTimer = null;
    heroPaused = !on;
    if (on && heroList.length > 1) heroTimer = setInterval(() => heroShowPhoto(heroAt + 1), HERO_SECONDS * 1000);
    const b = $('#heroPause');
    b.textContent = on ? 'Pause' : 'Play';
    b.setAttribute('aria-pressed', String(!on));
    b.hidden = heroList.length < 2;
  }

  function startHero() {
    if (!all.length) return;
    heroList = all.slice();
    for (let i = heroList.length - 1; i > 0; i--) {   // a fresh order each visit
      const j = Math.floor(Math.random() * (i + 1));
      [heroList[i], heroList[j]] = [heroList[j], heroList[i]];
    }
    $('#heroShow').hidden = false;
    heroShowPhoto(0, true);
    heroPlay(!heroPaused);
  }

  $('#heroPause').addEventListener('click', () => heroPlay(heroPaused));

  /* clicking the slideshow opens that photo in the full-screen viewer */
  $('#heroFrame').addEventListener('click', () => {
    const p = heroList[heroAt];
    if (!p) return;
    if (!shown.some(x => x.id === p.id)) { $('#danceSelect').value = ''; drawGrid(); }
    heroPlay(false);
    open(shown.findIndex(x => x.id === p.id), false);
  });

  /* rest while the page is in the background */
  document.addEventListener('visibilitychange', () => {
    if (!heroList.length) return;
    if (document.hidden) { clearInterval(heroTimer); heroTimer = null; }
    else if (!heroPaused) heroPlay(true);
  });

  /* ---------- sharing photos ---------- */

  const form = $('#shareForm');
  const status = $('#shareStatus');
  let robotToken = '';
  let robotAt = 0;
  let robotWidget = null;
  let chosen = [];

  function say(text, kind) {
    status.textContent = text;
    status.className = 'status' + (kind ? ' status-' + kind : '');
  }

  /* the dance list comes from the club calendar: dances that have already happened */
  function fillDances(events) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    const past = (events || []).filter(e => e.type === 'dance' && e.date <= today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 24);
    const sel = $('#shareDance');
    sel.replaceChildren(new Option('Choose a dance…', ''));
    past.forEach(e => sel.append(new Option(niceDate(e.date) + ' – ' + e.title, e.date + '|' + e.title)));
    sel.append(new Option('Another dance or club event…', 'other'));
  }

  fetch('/api/events', { cache: 'no-store' })
    .then(r => r.json()).then(d => fillDances(d.events))
    .catch(() => fetch('data/events.json').then(r => r.json()).then(fillDances).catch(() => fillDances([])));

  $('#shareDance').addEventListener('change', () => {
    $('#otherEvent').hidden = $('#shareDance').value !== 'other';
  });
  $('#otherDate').max = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

  function drawChosen() {
    const box = $('#chosen');
    box.replaceChildren();
    box.hidden = !chosen.length;
    chosen.forEach((f, i) => {
      const item = el('div', '', 'chosen-item');
      const img = el('img');
      img.alt = '';
      img.src = URL.createObjectURL(f);
      img.addEventListener('load', () => URL.revokeObjectURL(img.src), { once: true });
      const x = el('button', '×', 'chosen-remove');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove ' + f.name);
      x.addEventListener('click', () => { chosen.splice(i, 1); drawChosen(); });
      item.append(img, x);
      box.append(item);
    });
    $('#chosenCount').textContent = chosen.length ? chosen.length + ' of up to ' + MAX_FILES + ' photos chosen' : '';
  }

  $('#shareFiles').addEventListener('change', ev => {
    const files = [...ev.target.files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|heic|webp)$/i.test(f.name));
    chosen = chosen.concat(files).slice(0, MAX_FILES);
    if (files.length && chosen.length === MAX_FILES) say('You can send up to ' + MAX_FILES + ' photos at a time. Send these, then share more.', '');
    ev.target.value = '';
    drawChosen();
  });

  /* Shrink a photo in the browser. Re-drawing it also removes hidden details like GPS location. */
  function prepare(file) {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then(bmp => {
      const make = (max, quality) => {
        const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * scale);
        c.height = Math.round(bmp.height * scale);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(bmp, 0, 0, c.width, c.height);
        return new Promise((res, rej) => c.toBlob(b => b ? res({ blob: b, w: c.width, h: c.height }) : rej(new Error('encode')), 'image/jpeg', quality));
      };
      return Promise.all([make(1600, 0.82), make(480, 0.75)]);
    });
  }

  /* robot check */
  function startRobotCheck() {
    if (!TURNSTILE_SITE_KEY) {
      $('#robot').textContent = 'Photo sharing opens soon.';
      $('#shareBtn').disabled = true;
      return;
    }
    window.vctTurnstileReady = () => {
      robotWidget = window.turnstile.render('#robot', {
        sitekey: TURNSTILE_SITE_KEY,
        callback: t => { robotToken = t; robotAt = Date.now(); },
        'refresh-expired': 'auto',
        'expired-callback': () => { robotToken = ''; },
        'error-callback': () => { robotToken = ''; }
      });
    };
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=vctTurnstileReady';
    s.async = true;
    s.defer = true;
    document.head.append(s);
  }

  function resetRobot() {
    robotToken = '';
    if (window.turnstile && robotWidget !== null) window.turnstile.reset(robotWidget);
  }

  startRobotCheck();

  form.addEventListener('submit', ev => {
    ev.preventDefault();
    let date = '', title = '';
    const pick = $('#shareDance').value;
    if (pick === 'other') {
      date = $('#otherDate').value;
      title = $('#otherTitle').value.trim();
      if (!date) return say('Choose the date of the event.', 'bad');
      if (!title) return say('Give the event a name, like “Club Christmas party”.', 'bad');
    } else if (pick) {
      [date, title] = [pick.slice(0, 10), pick.slice(11)];
    } else {
      return say('Choose the dance your photos are from.', 'bad');
    }
    if (!chosen.length) return say('Choose at least one photo.', 'bad');
    if (!$('#consent').checked) return say('Please check the box to confirm the photos are OK to post.', 'bad');
    if (!robotToken) return say('Please complete the “I’m not a robot” check.', 'bad');
    if (Date.now() - robotAt > 4 * 60 * 1000) {
      resetRobot();
      return say('The “I’m not a robot” check expired. Wait for a new check mark, then tap Send photos again.', 'bad');
    }

    const btn = $('#shareBtn');
    btn.disabled = true;
    const fd = new FormData();
    fd.append('token', robotToken);
    fd.append('date', date);
    fd.append('title', title);
    fd.append('name', $('#shareName').value.trim());
    fd.append('caption', $('#shareCaption').value.trim());

    const sizes = [];
    const failed = [];
    let step = Promise.resolve();
    chosen.forEach((f, i) => {
      step = step.then(() => {
        say('Getting photo ' + (i + 1) + ' of ' + chosen.length + ' ready…');
        return prepare(f).then(([full, thumb]) => {
          fd.append('photo', full.blob, 'photo' + i + '.jpg');
          fd.append('thumb', thumb.blob, 'thumb' + i + '.jpg');
          sizes.push({ w: full.w, h: full.h });
        }).catch(() => failed.push(f.name));
      });
    });

    step.then(() => {
      if (failed.length) throw new Error('This phone or computer couldn’t open ' + failed.join(', ') + '. Remove ' + (failed.length > 1 ? 'them' : 'it') + ' and try again, or send a JPG copy.');
      fd.append('sizes', JSON.stringify(sizes));
      say('Sending ' + chosen.length + ' photo' + (chosen.length > 1 ? 's' : '') + '…');
      return fetch('/api/photos', { method: 'POST', body: fd });
    })
      .then(r => r.json().catch(() => ({})).then(j => {
        if (!r.ok) throw new Error(j.error || 'Your photos didn’t go through. Please try again.');
        return j;
      }))
      .then(j => {
        const n = j.count;
        form.reset();
        chosen = [];
        drawChosen();
        $('#otherEvent').hidden = true;
        say('Thank you! Your ' + (n > 1 ? n + ' photos were' : 'photo was') + ' sent. ' + (n > 1 ? 'They’ll' : 'It’ll') + ' appear here once a club officer approves ' + (n > 1 ? 'them' : 'it') + '.', 'good');
      })
      .catch(err => say(err.message, 'bad'))
      .finally(() => { btn.disabled = !TURNSTILE_SITE_KEY; resetRobot(); });
  });
})();
