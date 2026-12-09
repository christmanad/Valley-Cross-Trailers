# Valley Cross Trailers website — starter
Upload the contents of this folder (not the enclosing folder) to the root of your GitHub repository. This is a static site with no build step. For a Cloudflare Pages Git integration, use no framework, no build command, and the repository root as output directory (if the interface requires a value, use `.`). Test on the provided pages.dev URL before adding a custom domain.

Local preview: run `python -m http.server 8000` in this folder, then visit http://localhost:8000. Opening HTML directly may block JSON loading.

Update `data/events.json` to add events. Each entry uses title, type (dance or lesson), date (YYYY-MM-DD), optional time, location, description and flyer. Upload a flyer into `flyers/`, then set flyer to e.g. `flyers/black-white-ball.pdf`. Keep JSON commas and quotes valid. Upcoming events use Spokane local dates. Add each lesson date separately if you want weekly listings. The current lessons record represents the start of the course, not every session.

Before launch: confirm event times, lesson location, contact details, remaining dance dates and add actual flyers. No administration dashboard, calendar grid, form backend or automatic recurring lessons is included yet. Fonts use local Montserrat/Open Sans if installed, otherwise Arial. Original supplied logo is included unchanged.
