/* ==========================================================
   Valley Cross Trailers – events
   Reads data/events.json and fills:
     [data-events="dance|lesson|all"]   event cards
       (add data-next to show only the next one)
     [data-month-calendar]              month grid on calendar.html
   A lesson course can be one entry with "repeat": "weekly"
   and "count": 12 – it is shown as each weekly session.
   ========================================================== */

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).formatToParts(new Date());

const part = k => today.find(p => p.type === k).value;
const localDate = `${part('year')}-${part('month')}-${part('day')}`;

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function toDate(iso) {
  return new Date(iso + 'T12:00:00');
}

function iso(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function longDate(isoDate) {
  return toDate(isoDate).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  });
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/* Turn a weekly course into one entry per session */
function expand(events) {
  const out = [];

  events.forEach(e => {
    const id = slug(e.title + '-' + e.date);
    const count = e.repeat === 'weekly' ? Number(e.count) || 1 : 1;

    for (let i = 0; i < count; i++) {
      const d = toDate(e.date);
      d.setDate(d.getDate() + i * 7);

      out.push({
        ...e,
        id,
        date: iso(d),
        session: count > 1 ? i + 1 : 0,
        sessions: count,
        lastDate: count > 1 ? (() => {
          const end = toDate(e.date);
          end.setDate(end.getDate() + (count - 1) * 7);
          return iso(end);
        })() : ''
      });
    }
  });

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* Small preview picture for a flyer: flyers/X.png -> flyers/previews/X.webp.
   Flyers uploaded through the editor are already shrunk. */
function preview(file) {
  const m = /^flyers\/([^/]+)\.(png|jpe?g)$/i.exec(file);
  return m ? 'flyers/previews/' + m[1] + '.webp' : file;
}

function link(text, file, download = false) {
  const a = el('a', text);
  a.href = encodeURI(file);

  if (download) {
    a.download = '';
  } else {
    a.target = '_blank';
    a.rel = 'noopener';
  }

  return a;
}

/* One event as an admission ticket: date stub, details, flyer */
function card(e) {
  const d = toDate(e.date);
  const n = el('article', '', 'ticket ticket-' + e.type);
  n.id = e.id;

  const stub = el('div', '', 'ticket-stub');
  stub.append(
    el('span', d.toLocaleDateString('en-US', { month: 'short' }), 'm'),
    el('span', String(d.getDate()), 'd'),
    el('span', d.toLocaleDateString('en-US', { weekday: 'long' }), 'w')
  );

  const body = el('div', '', 'ticket-body');
  body.append(el('h3', e.title));

  let kind = e.type === 'dance' ? 'Club dance' : 'Lessons';
  if (e.session) {
    const until = toDate(e.lastDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    kind += `, week ${e.session} of ${e.sessions} (weekly through ${until})`;
  }
  body.append(el('p', kind, 'ticket-kind'));

  const facts = el('dl', '', 'ticket-facts');
  /* the date, then the time kept on one line */
  const when = el('dd');
  when.append(document.createTextNode(longDate(e.date) + (e.time ? ', ' : '')));
  if (e.time) when.append(el('span', e.time, 'nowrap'));
  facts.append(el('dt', 'When'), when);

  [
    ['Cost', e.admission],
    ['Dancing', e.dancing],
    ['Caller', e.caller],
    ['Cuer', e.cuer]
  ].forEach(([k, v]) => {
    if (v) facts.append(el('dt', k), el('dd', v));
  });
  body.append(facts);

  if (e.description) body.append(el('p', e.description));

  if (e.flyer || e.pdf) {
    const links = el('div', '', 'ticket-links');
    if (e.flyer) links.append(link('View flyer', e.flyer));
    if (e.pdf) links.append(link('Download PDF', e.pdf, true));
    body.append(links);
  }

  n.append(stub, body);

  if (e.flyer) {
    const a = el('a', '', 'ticket-flyer');
    a.href = encodeURI(e.flyer);
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('aria-label', 'Open the flyer for ' + e.title);

    const img = el('img');
    img.src = encodeURI(preview(e.flyer));
    img.addEventListener('error', () => {
      if (img.src !== new URL(encodeURI(e.flyer), location.href).href) img.src = encodeURI(e.flyer);
    }, { once: true });
    img.alt = '';
    img.loading = 'lazy';

    a.append(img);
    n.append(a);
  }

  return n;
}

/* Event cards: a weekly course shows only its next session */
function fillLists(all) {
  const upcoming = all.filter(e => e.date >= localDate);
  const seen = new Set();
  const listed = upcoming.filter(e => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });

  document.querySelectorAll('[data-events]').forEach(n => {
    const type = n.dataset.events;
    let list = type === 'all' ? listed : listed.filter(e => e.type === type);

    if (n.hasAttribute('data-next')) list = list.slice(0, 1);

    n.replaceChildren(
      ...(list.length ? list.map(card) : [el('p', 'New dates are posted here as soon as they are set. Call or text Adam at 406-871-0607 to ask what is coming up.', 'empty-note')])
    );
  });
}

/* Month grid */
function monthCalendar(root, all) {
  const grid = root.querySelector('[data-month-grid]');
  const title = root.querySelector('[data-month-title]');
  const byDate = {};

  all.forEach(e => (byDate[e.date] = byDate[e.date] || []).push(e));

  const start = toDate(localDate);
  let year = start.getFullYear();
  let month = start.getMonth();

  function draw() {
    const first = new Date(year, month, 1, 12);
    title.textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    const cells = [];
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(d => cells.push(el('div', d, 'month-dow')));

    for (let i = 0; i < first.getDay(); i++) cells.push(el('div', '', 'month-day empty'));

    const days = new Date(year, month + 1, 0).getDate();

    for (let d = 1; d <= days; d++) {
      const key = iso(new Date(year, month, d, 12));
      const cell = el('div', '', 'month-day');
      if (key === localDate) cell.classList.add('today');
      if (key < localDate) cell.classList.add('past');

      cell.append(el('span', String(d), 'day-num'));

      (byDate[key] || []).forEach(e => {
        const label = e.session ? `${e.title} (wk ${e.session})` : e.title;
        const a = el('a', '', 'cal-event cal-' + e.type);
        a.append(el('span', label, 'cal-full'), el('span', e.type === 'dance' ? 'Dance' : 'Lesson', 'cal-short'));
        a.href = '#' + e.id;
        a.title = [label, e.time, e.location].filter(Boolean).join(' • ');
        cell.append(a);
      });

      cells.push(cell);
    }

    grid.replaceChildren(...cells);
  }

  root.querySelector('[data-month-prev]').addEventListener('click', () => {
    month -= 1;
    if (month < 0) { month = 11; year -= 1; }
    draw();
  });

  root.querySelector('[data-month-next]').addEventListener('click', () => {
    month += 1;
    if (month > 11) { month = 0; year += 1; }
    draw();
  });

  draw();
}

/* The live calendar comes from the website's editor (/api/events).
   data/events.json is the starting list, used if the editor can't be reached. */
function getJSON(url) {
  return fetch(url, { cache: 'no-store' }).then(r => {
    if (!r.ok) throw new Error('Schedule unavailable');
    return r.json();
  });
}

getJSON('/api/events')
  .then(d => d.events)
  .catch(() => getJSON('data/events.json'))
  .then(events => {
    const all = expand(events);
    fillLists(all);
    document.querySelectorAll('[data-month-calendar]').forEach(n => monthCalendar(n, all));
  })
  .catch(() => {
    document.querySelectorAll('[data-events]').forEach(n => {
      n.replaceChildren(el('p', 'The schedule could not load. Refresh the page to try again.', 'empty-note'));
    });
    document.querySelectorAll('[data-month-grid]').forEach(n => {
      n.replaceChildren(el('p', 'The calendar could not load. Refresh the page to try again.', 'month-error'));
    });
  });
