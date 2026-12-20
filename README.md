# Valley Cross Trailers website — starter
Upload the contents of this folder (not the enclosing folder) to the root of your GitHub repository. This is a static site with no build step. For a Cloudflare Pages Git integration, use no framework, no build command, and the repository root as output directory (if the interface requires a value, use `.`). Test on the provided pages.dev URL before adding a custom domain.

Local preview: run `python -m http.server 8000` in this folder, then visit http://localhost:8000. Opening HTML directly may block JSON loading.

Update `data/events.json` to add events. Each entry uses title, type (dance or lesson), date (YYYY-MM-DD), and optional time, location, admission, dancing, caller, cuer, description, flyer (image) and pdf. Upload a flyer into `flyers/`, then set flyer to e.g. `flyers/black-white-ball.pdf`. Keep JSON commas and quotes valid. Upcoming events use Spokane local dates. For a weekly class, add `"repeat": "weekly"` and `"count": 12` to one entry: the calendar shows every session, and lists show the next one. The calendar page has a month grid built from the same file.

Before launch: confirm event times, lesson location, contact details, remaining dance dates and add actual flyers. No administration dashboard or form backend is included. Fonts use local Montserrat/Open Sans if installed, otherwise Arial. Original supplied logo is included unchanged.

## Design
Colors come from the club logo plus Spokane: barn red `#A1282C`, harvest gold `#E4A93C`, lettering ink `#1F2433`, straw `#F3E7CC`, ponderosa green `#2E4636`. Headings use Zilla Slab and body text uses Public Sans (Google Fonts). The Spokane horizon (`images/spokane-skyline.svg`) and pine ridge (`images/pine-ridge.svg`) sit at the bottom of the red page headers. `images/logo-clear.webp` is the logo with its background removed, used in the header.

## Editing the calendar
Club officers edit dances and lessons at `/edit.html` (also linked at the bottom of the Calendar page).
It asks for the editing passcode, which is the secret `EDIT_PASSCODE` in Cloudflare
(Workers & Pages → valley-cross-trailers → Settings → Variables and Secrets).
Events and uploaded flyers are kept in the Cloudflare storage `valley-cross-trailers-calendar`;
a dated backup is kept for 90 days each day the calendar is saved. `data/events.json` is only the starting list.
`worker.js` is the small program that saves and serves the calendar.

## Contact form
Messages are emailed through Web3Forms. The club's access key goes in `js/contact.js` (`WEB3FORMS_KEY`).
Until it's filled in, the form asks visitors to call or text Adam instead.

## Flyers, link previews and search
- Each flyer picture in `flyers/` has a small preview in `flyers/previews/` (same name, `.webp`) that the event tickets and posters show; "View flyer" still opens the full-size file. When adding a flyer by hand, add a preview too, or upload it through the calendar editor, which shrinks pictures automatically.
- `images/share.jpg` is the picture shown when the site is shared on Facebook or in a text message.
- `sitemap.xml` and `robots.txt` help search engines. The site's address, https://www.valleycrosstrailers.com, is written into every page's link-preview tags and into `sitemap.xml` and `robots.txt`; if it ever changes, update those. `worker.js` sends visitors who leave off the www to the www address.

## Dance photos
- Visitors share photos on `/photos.html`. They pick the dance (from the calendar's past dances, or "another event"), choose up to 12 photos, and pass Cloudflare's Turnstile robot check. Photos are shrunk in the browser and their hidden details (such as GPS location) are removed before sending.
- Shared photos wait for approval at `/edit-photos.html` (same passcode as the calendar editor). Approve or delete them there, and fix the event, date, caption or name of photos already on the website, or remove them.
- Pictures are stored in the R2 storage `valley-cross-trailers-photos` (binding `PHOTOS`); their details are in the calendar storage. The program is `photos-api.js`, used by `worker.js`.
- Settings: the Turnstile site key is at the top of `js/photos.js`; the Turnstile secret key is the Cloudflare secret `TURNSTILE_SECRET`.
