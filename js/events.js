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


/* ---------- "Add to my calendar" ---------- */

const HALL_ADDRESS = 'Western Dance Center, 1901 N Sullivan Rd, Spokane Valley, WA 99216';
const SITE_URL = 'https://www.valleycrosstrailers.com';

/* "7:00–9:00 PM" -> ["190000", "210000"] */
function clockTimes(text) {
  const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:[–—-]|to)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(text || '');
  if (!m) return null;
  const endAp = m[6].toLowerCase();
  const startAp = (m[3] || endAp).toLowerCase();
  const h24 = (h, ap) => (Number(h) % 12) + (ap === 'pm' ? 12 : 0);
  let sh = h24(m[1], startAp);
  const eh = h24(m[4], endAp);
  if (!m[3] && sh > eh) sh -= 12;
  const f = (h, mm) => String(h).padStart(2, '0') + (mm || '00') + '00';
  return [f(sh, m[2]), f(eh, m[5])];
}

function placeOf(e) {
  return !e.location || /western dance center/i.test(e.location) ? HALL_ADDRESS : e.location;
}

function detailsOf(e) {
  return [
    e.type === 'dance' ? 'Valley Cross Trailers club dance' : 'Valley Cross Trailers beginner lessons',
    e.admission && 'Cost: ' + e.admission,
    e.dancing,
    e.caller && 'Caller: ' + e.caller,
    e.cuer && 'Cuer: ' + e.cuer,
    e.description,
    SITE_URL + (e.type === 'dance' ? '/dances.html' : '/lessons.html')
  ].filter(Boolean).join('\n');
}

/* weeks left in a lesson course, counting the one shown */
function weeksLeft(e) {
  return e.session ? e.sessions - e.session + 1 : 1;
}

function icsText(e) {
  const esc = t => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const day = e.date.replace(/-/g, '');
  const t = clockTimes(e.time);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Valley Cross Trailers//Club Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE',
    'TZID:America/Los_Angeles',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:-0800',
    'TZOFFSETTO:-0700',
    'TZNAME:PDT',
    'DTSTART:19700308T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0700',
    'TZOFFSETTO:-0800',
    'TZNAME:PST',
    'DTSTART:19701101T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'UID:' + e.id + '-' + day + '@valleycrosstrailers.com',
    'DTSTAMP:' + stamp
  ];
  if (t) {
    lines.push('DTSTART;TZID=America/Los_Angeles:' + day + 'T' + t[0], 'DTEND;TZID=America/Los_Angeles:' + day + 'T' + t[1]);
  } else {
    const next = toDate(e.date);
    next.setDate(next.getDate() + 1);
    lines.push('DTSTART;VALUE=DATE:' + day, 'DTEND;VALUE=DATE:' + iso(next).replace(/-/g, ''));
  }
  if (weeksLeft(e) > 1) lines.push('RRULE:FREQ=WEEKLY;COUNT=' + weeksLeft(e));
  lines.push(
    'SUMMARY:' + esc(e.title),
    'LOCATION:' + esc(placeOf(e)),
    'DESCRIPTION:' + esc(detailsOf(e)),
    'URL:' + SITE_URL + (e.type === 'dance' ? '/dances.html' : '/lessons.html'),
    'END:VEVENT',
    'END:VCALENDAR'
  );
  /* calendar files want lines no longer than 75 characters */
  return lines.map(l => {
    let out = '';
    while (l.length > 74) { out += l.slice(0, 74) + '\r\n '; l = l.slice(74); }
    return out + l;
  }).join('\r\n') + '\r\n';
}

function googleLink(e) {
  const day = e.date.replace(/-/g, '');
  const t = clockTimes(e.time);
  let dates;
  if (t) {
    dates = day + 'T' + t[0] + '/' + day + 'T' + t[1];
  } else {
    const next = toDate(e.date);
    next.setDate(next.getDate() + 1);
    dates = day + '/' + iso(next).replace(/-/g, '');
  }
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates, ctz: 'America/Los_Angeles', location: placeOf(e), details: detailsOf(e) });
  if (weeksLeft(e) > 1) q.set('recur', 'RRULE:FREQ=WEEKLY;COUNT=' + weeksLeft(e));
  return 'https://calendar.google.com/calendar/render?' + q.toString();
}

function calendarButtons(e) {
  const box = el('div', '', 'add-cal');
  const ics = el('button', 'Add to my calendar', 'btn btn-small');
  ics.type = 'button';
  ics.setAttribute('aria-label', 'Add ' + e.title + ' to my calendar');
  ics.addEventListener('click', () => {
    const blob = new Blob([icsText(e)], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = slug(e.title) + '.ics';
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });
  const g = el('a', 'Google Calendar', 'add-cal-google');
  g.href = googleLink(e);
  g.target = '_blank';
  g.rel = 'noopener';
  g.setAttribute('aria-label', 'Add ' + e.title + ' to Google Calendar');
  box.append(ics, g);
  if (weeksLeft(e) > 1) box.append(el('span', 'Adds all ' + weeksLeft(e) + ' remaining weeks', 'add-cal-note'));
  return box;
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

  body.append(calendarButtons(e));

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
        if (e.time) a.append(el('span', e.time, 'cal-time'));   // shown when printed
        a.href = '#' + e.id;
        a.title = [label, e.time, e.location].filter(Boolean).join(' • ');
        cell.append(a);
      });

      /* on phones the whole day square can be tapped, not just the small label */
      const first = (byDate[key] || [])[0];
      if (first) {
        cell.classList.add('has-event');
        cell.addEventListener('click', ev => {
          if (ev.target.closest('a')) return;
          const card = document.getElementById(first.id);
          if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); history.replaceState(null, '', '#' + first.id); }
        });
      }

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
