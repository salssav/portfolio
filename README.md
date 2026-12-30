# Valentina — portfolio

Hand-coded HTML, CSS and vanilla JavaScript. No build step: open `index.html` in a browser.

The home page sits behind a misted plastic film: wipe it with the cursor (or a finger) and it fogs back over.

- `js/fog.js` — the fog and the wipe (finger smear or round brush), photo or video, crossfades between backgrounds
- `js/ethereal.js` — the soft, faded look of the photo
- `js/plastic.js` — creases and sheen of the plastic, seen where the fog is wiped
- `js/home.js` — all the dials for the home page
- `js/clock.js` — the live clock

## Adding a home background

1. Put the photo or video in `originals/homeBack` (this folder stays on your computer and is never published).
2. Run `node tools/web-images.mjs`.

That makes the web versions in `assets/homeBack` (photos resized, location and camera data removed; videos have their location removed) and updates the slideshow list in `js/backgrounds.js`. Compress big videos first (for example with HandBrake): aim for a few MB.

## Publishing

The site is published with GitHub Pages from the `main` branch: every push goes live within a minute or two.

Browsers keep the CSS and JS for up to 10 minutes. So that a change shows up straight away, the pages link them with a version tag (`base.css?v=2`): after changing any CSS or JS, raise the number in all four `index.html` files.

### Connecting a domain

1. In the repository on GitHub: **Settings → Pages → Custom domain**, enter the domain (e.g. `example.com`) and save. GitHub adds a `CNAME` file to the repository.
2. At the domain provider, add these DNS records:
   - four **A** records for `@`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - a **CNAME** record for `www` pointing to `salssav.github.io`
3. Wait until GitHub shows the domain as working (minutes to a few hours), then tick **Enforce HTTPS**.

## Fonts

- Sneaky Times by Collletttivo, SIL Open Font License (`fonts/LICENSE-sneaky-times.txt`)
- IBM Plex Mono, SIL Open Font License
