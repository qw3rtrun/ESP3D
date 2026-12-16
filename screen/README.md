# ESP3D screen UI

Touch-screen web UI for a phone, built from the TS35 mobile design in
[`design/ts35-mobile`](design/ts35-mobile/DESIGN.md). Same layout and
outputs as [`../embedded`](../embedded) (one gzipped page plus a C header), built
with [Vite](https://vite.dev) instead of webpack, in TypeScript with
[Preact](https://preactjs.com) (TSX components, hooks).

**Being wired to the printer page by page.** Every action calls
`printer.send()` with the Marlin G-code from DESIGN.md, and that G-code now goes
to the printer over the printer link (`src/core/link.ts`). Wired so far: the
G-code console (the printer's real output), Home (the printer's
temperatures, from `M155` reports or `M105` polls, and the link status) and
Motion (the position from `M114` after every move), Preheat (real
readings in the chart, the nozzle count from the reports) and Filament (the
cold-extrusion limit from `M302`, the printer's refusals as toasts) and
Endstops (the fitted switches and runout sensors from `M119`, polled every
second) and Leveling (points on the bed size from `M211`, the instruction shown
once `M400` + `M114` report the nozzle there) and Printer settings (the
EEPROM values from `M503`, edited on the keypad, `M500` / `M501`); Settings on
Main holds only the screen's own options. Temperatures, position and
switches are real on every page; print progress is still simulated in
`src/core/printer.ts` until its pages are wired.

The printer link is ESP3D's data WebSocket (`WS_DATA_FEATURE`) in plain text:
`ws://<board>:8282/` (port from `[ESP161]`) with no subprotocol. G-code goes out
as text lines and the printer's lines come back as text. One command is out at
a time; the next leaves on Marlin's `ok` (or after 3 s). When the board needs a
login, the link logs in with `[ESP500] pwd=` using the password typed on the
Log in screen, kept for the browser tab (`sessionStorage`). The socket takes
one client at a time; the console says so when another client holds it.
ESP3D's own commands (`[ESPxxx]`) stay on HTTP `/command`.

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
| `ws://…:8282/` | `websocket_server.cpp` (data socket, no subprotocol) | one client; welcome line; `[ESP500] pwd=` login, guests refused; G-code to the Marlin emulator (`config/marlin.js`), its lines back |

The Marlin emulator answers what the screens use: moves (`G0/G1`, `G90/G91`,
`G92`), `G28` (with `busy:`), heaters (`M104/M109/M140/M190`, `M105`, `M155`
reports), `M114`, `M115`, `M119`, fan, speed and flow, `M500/M501/M503`; other
commands get Marlin's `Unknown command`. G-code sent to `/command` reaches it too.
`ESP3D_PORT` and `ESP3D_STREAM_PORT` move the simulator off 8090 / 8282.

**Real Marlin.** `npm run dev:marlin` puts a real Marlin behind the printer
socket instead of the emulator: Marlin's own simulator (`MarlinSimulator`, its
serial port on TCP 127.0.0.1:8099), forwarded line by line like the board's
serial port (`config/marlin-tcp.js`). Any other address:
`node config/server.js --marlin=<host:port>` (or `ESP3D_MARLIN=<host:port>`),
for example a serial-to-TCP bridge to a printer. The simulator reconnects if
Marlin restarts.

The flash filesystem is the folder `server/flash` (1.38 MB, created with sample
files on first start, ignored by git; delete it to start over). Run with
`ESP3D_AUTH=off` to simulate a firmware without `AUTHENTICATION_FEATURE`.
The tests do not use the simulator: they swap in the in-memory stand-ins of
`test/mocks.ts` (`setEspFs`, `setEspFirmware`, `setEspAuth`, `setEspCommands`)
and a fake WebSocket (`FakeSocket`) for the printer link.

```sh
npm install
npm run dev        # Vite dev server on http://localhost:8088 + ESP3D simulator on :8090 (printer socket :8282)
npm run dev:marlin # the same, with the printer socket forwarded to MarlinSimulator on TCP :8099
npm run front      # the Vite dev server alone (ESP screens then get no answers)
npm run server     # the ESP3D simulator alone (config/server.js)
npm run typecheck  # tsc --noEmit
npm test           # Vitest unit + component tests (test:watch, coverage)
npm run pack       # vite build -> dist/index.html.gz (the only page file)
npm run build      # typecheck + test + pack + dist/screen.h
```

The production build (`config/vite.config.mts`) inlines JS and CSS into
index.html (`vite-plugin-singlefile`), minifies the HTML and compresses it with
zopfli (standard gzip format), leaving only `dist/index.html.gz`: about 57 KB,
of which the two embedded fonts are about 23 KB and Preact roughly 5–7 KB. JSX is compiled by Vite from tsconfig.json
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
packages: only the weights and characters the UI uses (Inter: ASCII and the
UI's symbols; JetBrains Mono: ASCII and a few symbols) and only kerning as
OpenType feature. Accented letters in file or network names are drawn with
a system font. After adding a
new symbol to the UI, regenerate them (`pip install fonttools brotli`, then
`python tools/subset_fonts.py`); the script lists characters a font lacks.
Both fonts are under the SIL Open Font License (`src/fonts/LICENSE-*.txt`).

## Layout

| Path | What |
|---|---|
| `src/index.tsx` | App start |
| `src/routes.ts` | Routes (DESIGN.md §7 navigation map), job-end redirect |
| `src/core/app.tsx` | App shell: hash router, `toast()`, `confirm()` and `ask()` sheets |
| `src/core/printer.ts` | Printer model: the G-code each action sends, the console log; simulated state for pages not yet wired |
| `src/core/link.ts` | Printer link: the data WebSocket in plain text, its login, `ok` pacing, reconnects |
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
back button goes.

**Offline mode.** The app starts in offline mode: it talks to the ESP3D board
only and opens no printer connection. The switch in Home's header (or
**Connect** on the status card) connects to the printer; switching it off
disconnects. If the board asks for a password, the app opens the Log in screen
and comes back once logged in; the Log in screen asks for the password even
when the board session is open, since the printer connection has no cookie. Pages are either online pages, about the printer (Preheat,
Keypad, Motion, Filament, Files, Confirm, Printing, Tuning, Finished, Recovery,
Tools, Leveling, Endstops, Console: `ONLINE_ROUTES` in `src/routes.ts`), or
offline pages, about the screen and the board (Home, ESP3D settings, Wi-Fi, ESP
files, ESP terminal, Firmware update, Log in, Settings, About). An online page
opened while the printer is not connected shows "Printer not connected" with
the link status and **Connect** instead, and turns into the page once
connected. On Home the printer tiles, the Print card and the quick actions are
faded until then.

## Tests

`test/` holds [Vitest](https://vitest.dev) tests, run in happy-dom with
[Testing Library](https://testing-library.com/docs/preact-testing-library/intro):

| File | Covers |
|---|---|
| `html.test.ts` | Formatting helpers |
| `printer.test.ts` | Printer model: the console log from the link, state, the G-code each action sends, the 1 s simulation |
| `link.test.ts` | Printer link: port, welcome, login, line splitting, `ok` pacing, reconnects |
| `marlin.test.ts` | The simulator's Marlin emulator |
| `espfs.test.ts` | ESP files client: path helpers, the mock filesystem, the HTTP requests |
| `espcmd.test.ts` | ESP commands client: the request, errors, answer formatting, the log cap |
| `espauth.test.ts` | ESP login client: the HTTP requests and answers, the mock |
| `espfw.test.ts` | ESP firmware update client: the mock, the HTTP request and its errors |
| `app.test.tsx` | Router, `toast()`, `confirm()` and `ask()` sheets, job-end redirect |
| `screens/*.test.tsx` | Every screen, rendered inside the real app and driven by clicks |
| `mocks.ts` | In-memory ESP3D board (files, firmware update, login, commands) and `FakeSocket` for the tests |

`test/setup.ts` fakes timers before the printer is created, so tests move the
printer clock explicitly (`tick()` in `test/helpers.tsx`) and each test starts
from a fresh printer and a fresh, logged-out board from `test/mocks.ts`. `npm run coverage` writes an HTML report to `coverage/`.
