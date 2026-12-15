# ESP3D screen UI

Touch-screen web UI for a phone, built from the TS35 mobile design in
[`design/ts35-mobile`](design/ts35-mobile/DESIGN.md). Same layout and
outputs as [`../embedded`](../embedded) (one gzipped page plus a C header), built
with [Vite](https://vite.dev) instead of webpack, in TypeScript with
[Preact](https://preactjs.com) (TSX components, hooks).

**Mostly UI only for now.** Printer state is simulated in `src/core/printer.ts`
(heaters warm up, prints progress, endstops follow the position). Every action
already calls `printer.send()` with the Marlin G-code from DESIGN.md; that is
where the ESP3D transport plugs in later.

The ESP files, ESP terminal, Firmware update and Log in screens are the
exception: `src/core/espfs.ts`, `espcmd.ts`, `espfw.ts` and `espauth.ts` talk to
the firmware's `/files`, `/command`, `/updatefw` and `/login` endpoints. On the
board they manage the real flash files, run real `[ESPxxx]` commands, update
the real firmware and log in for real.

## ESP3D simulator

In development the page talks to `config/server.js` instead of a board: Vite
forwards every request that is not its own (`/login`, `/files`, the flash
files, …) to it on port 8090, as if the page came from the board. It answers
like the firmware's HTTP handlers:

| URL | Firmware handler | Simulated |
|---|---|---|
| `/login` | `handle-login.cpp` | accounts `admin`/`admin` and `user`/`user`, `ESPSESSIONID` cookie, logout |
| `/files` | `handle-files.cpp`, `upload-files.cpp` | list, delete, delete folder, new folder, upload; refuses guests |
| `/updatefw` | `upload-updatefw.cpp` | admin only; on success "restarts", which logs everybody out |
| `/command` | `handle-command.cpp`, `core/commands/ESPxxx.cpp` | refuses guests; `[ESP]` (help read from `ESP0.cpp`), `[ESP111]`, `[ESP112]`, `[ESP420]`, `[ESP800]`, plain or `json`; other `[ESPxxx]` say they are not simulated, unknown ones are `Invalid Command`; G-code is "forwarded" |
| other paths | | the flash files, served at their path |

The flash filesystem is the folder `server/flash` (1.38 MB, created with sample
files on first start, ignored by git; delete it to start over). Run with
`ESP3D_AUTH=off` to simulate a firmware without `AUTHENTICATION_FEATURE`.
The tests do not use the simulator: they swap in the in-memory stand-ins of
`test/mocks.ts` (`setEspFs`, `setEspFirmware`, `setEspAuth`, `setEspCommands`).

```sh
npm install
npm run dev        # Vite dev server on http://localhost:8088 + ESP3D simulator on :8090
npm run front      # the Vite dev server alone (ESP screens then get no answers)
npm run server     # the ESP3D simulator alone (config/server.js)
npm run typecheck  # tsc --noEmit
npm test           # Vitest unit + component tests (test:watch, coverage)
npm run pack       # vite build -> dist/index.html.gz (the only page file)
npm run build      # typecheck + test + pack + dist/screen.h
```

The production build (`config/vite.config.mts`) inlines JS and CSS into
index.html (`vite-plugin-singlefile`), minifies the HTML and compresses it with
zopfli (standard gzip format), leaving only `dist/index.html.gz`: about 62 KB,
of which the two embedded fonts are about 30 KB and Preact roughly 5–7 KB. JSX is compiled by Vite from tsconfig.json
(`jsxImportSource: "preact"`), so the dev server does full reloads, not hot swaps.

`config/buildheader.js` turns the page into a C array (`screen_html_gz`) in
`dist/screen.h` and copies it to `esp3d/src/modules/http/screen.h`, like
`../embedded` does for `embedded.h`. Commit the regenerated header with the UI
change. Format with `python tools/format_sources.py`.

## In the firmware

With `SCREEN_UI_FEATURE` defined (in `esp3d/myconfig.h`; it needs
`HTTP_FEATURE`), the ESP3D web server serves the page at
`http://<esp-address>/screen` (`handlers/handle-screen.cpp`), gzipped, next to
the WebUI on `/`. It adds about 62 KB of flash. The page has no other files and
navigates with `#/...` hashes, so `/screen` is the only route it needs.

## Fonts

The page must work without internet (the printer's network usually has none),
so it loads nothing from outside: the Inter and JetBrains Mono fonts are inlined
from `src/fonts/`. Those files are small subsets made by
`tools/subset_fonts.py` from the `inter-ui` and `@fontsource-variable/jetbrains-mono`
packages: only the weights and characters the UI uses (Inter: ASCII, Latin-1
and the UI's symbols; JetBrains Mono: ASCII and a few symbols). After adding a
new symbol to the UI, regenerate them (`pip install fonttools brotli`, then
`python tools/subset_fonts.py`); the script lists characters a font lacks.
Both fonts are under the SIL Open Font License (`src/fonts/LICENSE-*.txt`).

## Layout

| Path | What |
|---|---|
| `src/index.tsx` | App start |
| `src/routes.ts` | Routes (DESIGN.md §7 navigation map), job-end redirect |
| `src/core/app.tsx` | App shell: hash router, `toast()`, `confirm()` and `ask()` sheets |
| `src/core/printer.ts` | Mock printer model + the G-code each action sends |
| `src/core/espfs.ts` | ESP flash files: HTTP client for `/files` |
| `src/core/espfw.ts` | ESP firmware update: HTTP client for `/updatefw` |
| `src/core/espcmd.ts` | ESP commands: HTTP client for `/command`, the terminal log |
| `src/core/espauth.ts` | ESP login: HTTP client for `/login`, the shared session |
| `src/core/upload.ts` | Multipart upload in the firmware's format, with progress |
| `src/core/ui.tsx`, `icons.tsx` | Shared components (Header, Toggle, Seg, Stat, …) and icons |
| `src/screens/*.tsx` | One component per screen |
| `src/style.css` | Design tokens and component styles |

Screens are addressed by hash: `#/main`, `#/preheat`, `#/keypad?h=e0`, `#/esp`, `#/network`, `#/espfiles`, `#/espupdate`, `#/espterm`, `#/login`, `#/files`,
`#/printing`, … Each screen gets the query string as `params`; an optional `back=<route>` parameter sets where the header's
back button goes. On first load with a saved job the app opens `#/recovery`
(DESIGN.md §7); tap **Not now** to reach Home.

## Tests

`test/` holds [Vitest](https://vitest.dev) tests, run in happy-dom with
[Testing Library](https://testing-library.com/docs/preact-testing-library/intro):

| File | Covers |
|---|---|
| `html.test.ts` | Formatting helpers |
| `printer.test.ts` | Mock printer model: state, the G-code each action sends, the 1 s simulation |
| `espfs.test.ts` | ESP files client: path helpers, the mock filesystem, the HTTP requests |
| `espcmd.test.ts` | ESP commands client: the request, errors, answer formatting, the log cap |
| `espauth.test.ts` | ESP login client: the HTTP requests and answers, the mock |
| `espfw.test.ts` | ESP firmware update client: the mock, the HTTP request and its errors |
| `app.test.tsx` | Router, `toast()`, `confirm()` and `ask()` sheets, job-end redirect |
| `screens/*.test.tsx` | Every screen, rendered inside the real app and driven by clicks |
| `mocks.ts` | In-memory ESP3D board (files, firmware update, login, commands) for the tests |

`test/setup.ts` fakes timers before the printer is created, so tests move the
printer clock explicitly (`tick()` in `test/helpers.tsx`) and each test starts
from a fresh printer and a fresh, logged-out board from `test/mocks.ts`. `npm run coverage` writes an HTML report to `coverage/`.
