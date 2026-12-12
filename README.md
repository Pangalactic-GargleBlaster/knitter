# Knitter

Turn photos into knitting charts. A Christmas gift for Mom.

Knitter is a **Progressive Web App (PWA)**: a website that installs to the home screen of her
iPhone and iPad, opens full-screen, works offline, and keeps her patterns and progress on the device.

## Planned features

- Pick a photo, crop it, and adjust brightness and contrast.
- Downsample to a stitch grid of whatever size she wants, sized from her **gauge**, with optional
  rectangular (true-to-gauge) cells.
- Reduce the photo to 2–3 colors (k-means), each of which she can override with her actual yarn colors.
- Optional dithering for detail.
- A chart view with knitting conventions: row 1 at the bottom, gridlines every 10, numbered edges,
  and symbols as well as colors.
- A row tracker: mark rows done, highlight the current row, and show it as text ("Row 14: 3 A, 5 B, …").
- A yarn estimate per color.
- Export/Import backups through the iOS share sheet.
- Filters (despeckle, minimum run length), and float warnings for stranded colorwork. These come later.

## Layout

```
Knitter/
├── package.json     dependencies and scripts
├── vite.config.ts   build config, PWA manifest, offline caching
├── tsconfig.json    TypeScript settings
├── code/
│   ├── ui/          what she sees: index.html, screens, styles
│   │   └── public/  icons and static files (icon.svg is the source; PNGs are generated)
│   └── backend/     everything else: pattern model, image processing, GPU, storage
└── dist/            build output (generated, not committed)
```

"Backend" here means non-UI code that runs on her device. There is no server.

## Commands

Run from the `Knitter` folder:

| Command             | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `npm install`       | Install dependencies (first time only).                             |
| `npm run dev`       | Dev server with hot reload. The service worker is off in dev.       |
| `npm run build`     | Typecheck and build the production app into `dist/`.               |
| `npm run preview`   | Serve the production build: test offline mode and updates here.     |
| `npm run typecheck` | Typecheck only.                                                     |
| `npm run icons`     | Regenerate the PNG icons from `code/ui/public/icon.svg`.            |

## Testing on an Android phone

Service workers (offline mode, updates, installing) only run in a **secure context**: HTTPS or
`localhost`. If your phone opens the dev server by its LAN address (`http://192.168.x.x:5173`),
the page works but offline mode and installing don't. To fix that, make the phone see the server
as `localhost` over USB:

1. On the phone, enable Developer options and USB debugging, then plug it in.
2. Desktop Chrome → `chrome://inspect/#devices` → **Port forwarding** → add `5173 → localhost:5173`
   and `4173 → localhost:4173`. Alternatively, run `adb reverse tcp:5173 tcp:5173`.
3. On the phone, open `http://localhost:5173` (dev) or `http://localhost:4173` (preview).
4. `chrome://inspect` also gives you DevTools for the page on your phone.

To test offline mode and updates: run `npm run build`, then `npm run preview`, and install the app
from Chrome's menu ("Add to Home screen" / "Install app"). Turn on airplane mode and reopen it.

## Deploying to her devices

1. Host `dist/` on any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages).
2. On her iPhone or iPad, open the URL in Safari → Share → **Add to Home Screen**.
3. To ship an update, rebuild and re-upload. When she next opens the app online, it shows
   "A new version is ready" with an **Update** button. It never reloads on its own while she's mid-row.

**iOS notes.** Her devices use WebKit, not Chrome. Test on an iPhone or iPad before Christmas,
especially WebGPU, storage, and the install flow. Data is stored in the app's own storage, separate
from Safari, so clearing Safari's history doesn't touch it. **Deleting the home-screen icon deletes
her data**, which is why the app needs Export/Import backups.

## Tech choices

- **Vite** for the dev server and build, with **vite-plugin-pwa** (Workbox) to generate the service
  worker and manifest.
- **TypeScript**, plus `@webgpu/types` for the GPU API.
- **WebGPU** for image processing, with a WebGL2 or CPU fallback.
- **IndexedDB** for saved patterns and progress (`code/backend/storage.ts`). localStorage is too small for this.
