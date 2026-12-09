const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).formatToParts(new Date());

const part = k => today.find(p => p.type === k).value;

const localDate =
  `${part('year')}-${part('month')}-${part('day')}`;

function el(tag, text, cls) {
  const n = document.createElement(tag);

  if (text) n.textContent = text;
  if (cls) n.className = cls;

  return n;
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
  const n = el('article', '', 'card event-card');

  n.append(
    el(
      'div',
      e.type === 'dance' ? 'CLUB DANCE' : 'LESSONS',
      'eyebrow'
    ),
    el('h3', e.title),
    el(
      'p',
      new Date(e.date + 'T12:00:00').toLocaleDateString(
        'en-US',
        {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric'
        }
      ),
      'date'
    )
  );

  for (const k of ['time', 'location', 'description']) {
    if (e[k]) {
      n.append(el('p', e[k]));
    }
  }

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
        flyerButton(
          'View Full-Size Flyer',
          e.flyer,
          'button flyer-view'
        )
      );

      actions.append(
        flyerButton(
          'Download Image',
          e.flyer,
          'button secondary',
          true
        )
      );
    }

    if (e.pdf) {
      actions.append(
        flyerButton(
          'Download PDF',
          e.pdf,
          'button secondary',
          true
        )
      );
    }

    n.append(actions);
  }

  return n;
}

fetch('data/events.json')
  .then(r => {
    if (!r.ok) throw new Error('Schedule unavailable');
    return r.json();
  })
  .then(events => {
    events = events
      .filter(e => e.date >= localDate)
      .sort((a, b) => a.date.localeCompare(b.date));

    document.querySelectorAll('[data-events]').forEach(n => {
      const type = n.dataset.events;

      let list = type === 'all'
        ? events
        : events.filter(e => e.type === type);

      if (n.hasAttribute('data-next')) {
        list = list.slice(0, 1);
      }

      n.replaceChildren(
        ...(list.length
          ? list.map(card)
          : [el('p', 'Check back soon for upcoming dates.')])
      );
    });
  })
  .catch(() => {
    document.querySelectorAll('[data-events]').forEach(n => {
      n.textContent = 'The schedule is temporarily unavailable.';
    });
  });
