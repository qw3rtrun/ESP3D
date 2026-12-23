# ESP3D bridge web apps

The page the bridge firmware serves at `/`. There is one app per target, the
device behind the UART, and the firmware links in one of them (`ESP_SCREEN`
in `esp3d/configuration.h`):

| App | `ESP_SCREEN` | For | Page |
|---|---|---|---|
| `apps/generic` | `SCREEN_GENERIC` (default) | any UART device: configure the ESP8266 (Wi-Fi, ports, UART, passwords), update its firmware, and talk to the UART from the browser. It knows nothing about what is behind the UART | about 20 KB |
| `apps/marlin` | `SCREEN_MARLIN` | a Marlin 3D printer: the TS35 touch-screen design ([`apps/marlin/design`](apps/marlin/design/ts35-mobile/DESIGN.md)), with temperatures, motion, filament, leveling, endstops, EEPROM and a G-code console, plus generic's board pages | about 60 KB |

Each is one gzipped page built with [Vite](https://vite.dev), in TypeScript
with [Preact](https://preactjs.com). Everything is inlined: the board's
network may have no internet. Generic uses the system's fonts; Marlin embeds
two small font subsets (`apps/marlin/src/fonts`, `tools/subset_fonts.py`).

**Generic is the base.** The other apps import its code as `@generic/...`
(a Vite and TypeScript alias for `apps/generic/src`) and do not copy it: the
board clients and model (`core/`), the shell, the UI components, the
stylesheet and the board pages. Marlin shows generic's home at route `esp`
(`boardHub()` of `screens/main.tsx`, without the raw serial terminal, since
the printer link owns the UART), loads generic's `style.css` before its own,
and adds its icons to generic's. A new setting or board page shows in every
app. The firmware, `config/simboard.js` and the simulator are shared too.

## How it talks to the board

| What | How | Code |
|---|---|---|
| Login | `/login` (`handle-login.cpp`), `ESPSESSIONID` cookie | `apps/generic/src/core/espauth.ts` |
| Board info, settings, status, scan, restart | `/command` with `[ESP800]`, `[ESP400]`, `[ESP401]`, `[ESP420]`, `[ESP410]`, `[ESP444]` | `apps/generic/src/core/board.ts` (`espcmd.ts` sends) |
| Firmware update | `POST /updatefw` (`upload-updatefw.cpp`), `.bin` or `.bin.gz` | `apps/generic/src/core/espfw.ts`, `upload.ts` |
| Serial terminal | the WebSocket bridge, `ws://<board>:<port>/` ([ESP800] `WebSocketPort`): bytes out, UART bytes back as binary frames | `apps/generic/src/core/uart.ts` |
| Printer (marlin) | G-code lines over the same bridge, one command at a time, the next on Marlin's `ok` | `apps/marlin/src/core/link.ts` (over `uart.ts`), `printer.ts` |

`/command` runs `[ESPxxx]` only; anything else is refused (400), since the
UART belongs to the bridge client. The UART has one client at a time across
telnet and WebSocket: the terminal holds it while its page is open, and a
refused connection gets one text frame saying who has it.

The settings pages (Wi-Fi, Ports, UART, Security) are one form,
`apps/generic/src/core/form.tsx`, over `[ESP400]`'s list: each field names a setting by its
group and firmware name (`uart/uart` + `baud`), and the type, options and
limits come from the firmware. Save writes the changed ones with `[ESP401]`
and offers a restart when one of them needs it.

## Develop

```sh
npm install
npm run dev          # generic: Vite on http://localhost:8088 + the bridge simulator on :8090 (UART: echo)
npm run dev:marlin   # marlin: the same, with the Marlin emulator behind the UART
npm run typecheck    # tsc --noEmit, every app
npm test             # Vitest, every app and the simulator (test:watch, coverage)
npm run build        # typecheck + test + every page + every header
npm run build:marlin # typecheck + test + one page and its header (also build:generic)
```

The app is Vite's mode (`vite --mode marlin`, see `config/vite.config.mts`;
any other mode is generic): `front:<app>` serves it, `pack:<app>` writes
`dist/<app>/index.html.gz` (JS and CSS inlined, minified, zopfli).
`npm run convert-page` (`config/buildheader.js [app...]`) turns every page
built into `esp3d/src/modules/http/screens/<app>.h`. Every header is
committed, so the firmware builds without Node; `handle-root.cpp` includes
the one `ESP_SCREEN` selects. Commit the regenerated headers with the change
(CI fails when they are stale). Format with Prettier at width 160.

To add an app: `apps/<name>/src` with `index.html`, `index.tsx` and its
routes (importing what it reuses from `@generic`), its tests in
`apps/<name>/test`, a `pack:<name>` script and a place in `pack`, a
`SCREEN_<NAME>` in `esp3d_defines.h` with its `#include` in
`handle-root.cpp`, its name in `[ESP800]` (`ESP800.cpp`, `simboard.js`),
and a UART target for the simulator if it needs one.

### Bridge simulator

`config/server.js` stands in for the board. Vite forwards every request that
is not its own to it, as if the page came from the board.

- `/login`: `admin`/`admin` and `user`/`user`.
- `/command`: every command of [docs/Commands.md](../docs/Commands.md), from
  `config/simboard.js`, which follows `core/commands/ESPxxx.cpp`: the same
  access levels, value checks, parameter parsing and answer text. Without `cmd`, 400; `ping` answers 200.
  It holds `[ESP400]`'s settings, plus the ones `[ESP401]` alone writes
  (`P=18` setup), and a running state taken from them at boot: the Wi-Fi
  mode and the bridges' ports. As on the board, a port, `[ESP130]OFF` or a
  password applies at the restart (`[ESP444]RESTART`); `[ESP110]` and
  `[ESP115]` restart or stop the network and the bridges at once. Help comes
  from `ESP0.cpp`. It starts as a first start (`[ESP800]` `Setup: Enabled`);
  `[ESP130]`/`[ESP160]CLOSE` disconnect the bridge's client, `[ESP900]DISABLE`
  stops the UART, `[ESP444]RESET` goes back to the defaults, `[ESP500]LOGOUT`
  ends the session.
- `/updatefw`: admin only; a good upload "restarts".
- The bridges: WebSocket on 8282, telnet (raw TCP) on 2323 (`ESP3D_WS_PORT`,
  `ESP3D_TELNET_PORT`; HTTP on `ESP3D_PORT`, 8090), one client across both.
  A refused client gets the firmware's error (`error: another client is
  already connected`, `error: the UART is in use by telnet`) and is closed.
  UART bytes reach the client in batches, after 5 ms or at 512 bytes, as
  binary frames on the WebSocket.
- The UART's target (`--uart=`, or `ESP3D_UART`): by default it echoes each
  line (`echo: <line>`); `--uart=marlin` is the Marlin emulator
  (`config/targets/marlin.js`: moves, homing, heaters and their reports,
  `M114`, `M119`, `M503`/`M500`/`M501`, an SD card with a few files to list
  and print (`M20`, `M23`/`M24`/`M25`, `M27`, `M30`, `M524`) and the rest the
  marlin app sends);
  `--uart=<host:port>` is a TCP connection, e.g. to a serial-to-TCP tool or
  to Marlin's own simulator (MarlinSimulator, its serial port on TCP).
  `[ESP800]` says `Screen: marlin` with the emulator, else `generic`.

The log goes to the console with a level: `info` (the default) has one line
per `/command` request (the level of its session, the command, the HTTP code
and the answer), logins, the bridges' clients, setting changes and restarts;
`debug` adds every byte over the bridges, both ways (`telnet -> UART 5 B:
M105\n`, `UART -> websocket 12 B: …`, and what is dropped);
`error` keeps only errors. Choose it with `node config/server.js --log=debug`
or `ESP3D_LOG=debug` (`npm run server -- --log=debug`).

`startSimulator()` (exported by `server.js`) runs it from code; port 0 takes
a free one, `logLevel` and `log(level, tag, text)` take the log.

The tests use the same `simboard.js` behind a mock `/command`
(`apps/generic/test/mocks.ts`, a board already set up; marlin's tests import
it too), so the board code runs against the simulated firmware. Each app is a
Vitest project (`generic`, `marlin`) rendering its pages in the real app;
`test/simboard.test.ts` checks the simulated answers against the firmware's,
and the `simulator` project runs in Node: `test/server.test.ts` on real
sockets (`/command`, the bridges' echo, batching, refusals, `CLOSE`, the
Marlin target) and `test/marlin.test.ts` for the emulator. A change to a
command's answer goes in both the firmware and `simboard.js`.

## Layout

| Path | What |
|---|---|
| `config/` | Shared: Vite and Vitest configs (`paths.mts`: the apps, the `@generic` alias), `buildheader.js` (+ `header.txt`, `footer.txt`), the simulator (`server.js`, `simboard.js`, `targets/`) |
| `apps/generic/src/core/app.tsx` | Shell: hash router, `toast()`, `confirm()`, `ask()`; re-renders on its `models` (board and UART by default) |
| `apps/generic/src/core/board.ts` | The board model: info, settings, status, scan, restart |
| `apps/generic/src/core/form.tsx` | Settings form over `[ESP400]` |
| `apps/generic/src/core/uart.ts` | The WebSocket bridge client, line encoding |
| `apps/generic/src/core/esp*.ts` | `/login`, `/command`, `/updatefw` clients |
| `apps/generic/src/core/ui.tsx`, `icons.tsx` | Shared components and icons |
| `apps/generic/src/screens/*.tsx` | One component per page: `main` (Home, `boardHub()`), `serial`, `uart`, `wifi`, `ports`, `security`, `espupdate`, `espterm` (Commands), `status`, `login`, `restart` |
| `apps/marlin/src/core/link.ts`, `printer.ts` | The printer link (G-code over `uart.ts`) and the printer model |
| `apps/marlin/src/core/ui.tsx`, `icons.tsx` | Generic's components and icons, plus the printer's |
| `apps/marlin/src/screens/*.tsx` | The printer's pages; `routes.ts` adds generic's board pages under `esp` |
| `apps/*/test/`, `test/` | Each app's unit and page tests; the simulator's tests |

Pages are addressed by hash (`#/wifi?back=main`); `back=` sets where the
header's back button goes.

The marlin app prints from the printer's SD card: `M20 L` lists it, `M23` +
`M24` start a file, `M27` reports the progress (auto-reported with `M27 S2`
where the printer can, polled otherwise), and `M1000` / `M1000 C` resume or
forget a print after a power loss. Marlin does not say a file's print time,
filament or layers, so the app shows its size and estimates the time left
from the progress so far. When a print finishes it beeps (`M300`) and, with
auto-off, turns the heaters off and powers the printer off (`M81`) once they
are all below 50°; both options are kept in the browser (`localStorage`).
