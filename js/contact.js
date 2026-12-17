/* ==========================================================
   Valley Cross Trailers – contact form
   Messages are emailed through Web3Forms (web3forms.com).
   Paste the club's Web3Forms access key between the quotes.
   ========================================================== */

const WEB3FORMS_KEY = '9a3b7414-8eef-452e-aa7f-effee48935ee';

(() => {
  const form = document.getElementById('contactForm');
  if (!form) return;

  const msg = document.getElementById('formMsg');
  const btn = document.getElementById('sendBtn');
  const FALLBACK = 'Please call or text Adam at 406-871-0607 instead.';

  function say(text, kind) {
    msg.textContent = text;
    msg.className = 'status' + (kind ? ' status-' + kind : '');
  }

  const val = id => document.getElementById(id).value.trim();

  form.addEventListener('submit', ev => {
    ev.preventDefault();

    if (!val('name') || !val('email') || !val('message')) {
      return say('Please fill in your name, email and message.', 'bad');
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val('email'))) {
      return say('Check your email address. It should look like name@example.com.', 'bad');
    }
    if (val('website')) { // only robots fill in the hidden field
      form.reset();
      return say('Thank you! Your message was sent.', 'good');
    }
    if (!WEB3FORMS_KEY) {
      return say('The message form isn’t switched on yet. ' + FALLBACK, 'bad');
    }

    btn.disabled = true;
    say('Sending…');

    const data = {
      access_key: WEB3FORMS_KEY,
      subject: 'Valley Cross Trailers website: ' + val('topic') + ' (' + val('name') + ')',
      from_name: 'Valley Cross Trailers website',
      name: val('name'),
      email: val('email'),
      phone: val('phone') || '(not given)',
      topic: val('topic'),
      message: val('message')
    };

    const ctl = 'AbortController' in window ? new AbortController() : null;
    const timer = setTimeout(() => ctl && ctl.abort(), 30000);

    fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data),
      signal: ctl ? ctl.signal : undefined
    })
      .then(r => r.json().catch(() => ({})).then(j => ({ ok: r.ok && j.success === true })))
      .then(x => {
        if (!x.ok) throw new Error('not sent');
        form.reset();
        say('Thank you! Your message was sent. We’ll write back soon.', 'good');
      })
      .catch(() => say('Your message didn’t go through. Try again in a minute, or call or text Adam at 406-871-0607.', 'bad'))
      .finally(() => { clearTimeout(timer); btn.disabled = false; });
  });
})();
