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

function flyerButton(text, file, cls, download = false) {
  const a = el('a', text, cls);
  a.href = encodeURI(file);

  if (download) {
    a.download = '';
  } else {
    a.target = '_blank';
    a.rel = 'noopener';
  }

  return a;
}

function card(e) {
  const n = el('article', '', 'card event-card event-' + e.type);
  n.id = e.id;

  n.append(
    el('div', e.type === 'dance' ? 'CLUB DANCE' : 'LESSONS', 'eyebrow'),
    el('h3', e.title),
    el('p', longDate(e.date), 'date')
  );

  if (e.session) {
    const until = toDate(e.lastDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    n.append(el('p', `Week ${e.session} of ${e.sessions} • weekly through ${until}`, 'session'));
  }

  for (const k of ['time', 'location', 'admission', 'dancing']) {
    if (e[k]) n.append(el('p', e[k]));
  }

  const staff = [
    e.caller && 'Caller: ' + e.caller,
    e.cuer && 'Cuer: ' + e.cuer
  ].filter(Boolean).join(' • ');

  if (staff) n.append(el('p', staff, 'staff'));
  if (e.description) n.append(el('p', e.description));

  if (e.flyer) {
    const imageLink = el('a', '', 'flyer-preview');
    imageLink.href = encodeURI(e.flyer);
    imageLink.target = '_blank';
    imageLink.rel = 'noopener';

    const img = el('img', '', 'flyer');
    img.src = encodeURI(e.flyer);
    img.alt = 'Flyer for ' + e.title;
    img.loading = 'lazy';

    imageLink.append(img);
    n.append(imageLink);
  }

  if (e.flyer || e.pdf) {
    const actions = el('div', '', 'flyer-actions');

    if (e.flyer) {
      actions.append(
        flyerButton('View Full-Size Flyer', e.flyer, 'button flyer-view'),
        flyerButton('Download Image', e.flyer, 'button secondary', true)
      );
    }

    if (e.pdf) {
      actions.append(flyerButton('Download PDF', e.pdf, 'button secondary', true));
    }

    n.append(actions);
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
      ...(list.length ? list.map(card) : [el('p', 'Check back soon for upcoming dates.')])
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
        const a = el('a', label, 'cal-event cal-' + e.type);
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

fetch('data/events.json')
  .then(r => {
    if (!r.ok) throw new Error('Schedule unavailable');
    return r.json();
  })
  .then(events => {
    const all = expand(events);
    fillLists(all);
    document.querySelectorAll('[data-month-calendar]').forEach(n => monthCalendar(n, all));
  })
  .catch(() => {
    document.querySelectorAll('[data-events]').forEach(n => {
      n.textContent = 'The schedule is temporarily unavailable.';
    });
    document.querySelectorAll('[data-month-title]').forEach(n => {
      n.textContent = 'The calendar is temporarily unavailable.';
    });
  });
