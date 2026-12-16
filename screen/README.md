# ESP3D bridge web app

The page the bridge firmware serves at `/`: configure the ESP8266 (Wi-Fi,
ports, UART, passwords), update its firmware, and talk to the UART from the
browser. It knows nothing about what is behind the UART.

One gzipped page (about 44 KB) built with [Vite](https://vite.dev), in
TypeScript with [Preact](https://preactjs.com). Everything is inlined, fonts
included: the board's network may have no internet.

## How it talks to the board

| What | How | Code |
|---|---|---|
| Login | `/login` (`handle-login.cpp`), `ESPSESSIONID` cookie | `src/core/espauth.ts` |
| Board info, settings, status, scan, restart | `/command` with `[ESP800]`, `[ESP400]`, `[ESP401]`, `[ESP420]`, `[ESP410]`, `[ESP444]`, as `json` | `src/core/board.ts` (`espcmd.ts` sends) |
| Firmware update | `POST /updatefw` (`upload-updatefw.cpp`), `.bin` or `.bin.gz` | `src/core/espfw.ts`, `upload.ts` |
| Serial terminal | the WebSocket bridge, `ws://<board>:<port>/` ([ESP800] `WebSocketPort`): bytes out, UART bytes back as binary frames | `src/core/uart.ts` |

`/command` runs `[ESPxxx]` only; anything else is refused (400), since the
UART belongs to the bridge client. The UART has one client at a time across
telnet and WebSocket: the terminal holds it while its page is open, and a
refused connection gets one text frame saying who has it.

The settings pages (Wi-Fi, Ports, UART, Security) are one form,
`src/core/form.tsx`, over `[ESP400]`'s list: each field names a setting by its
group and firmware name (`uart/uart` + `baud`), and the type, options and
limits come from the firmware. Save writes the changed ones with `[ESP401]`
and offers a restart when one of them needs it.

## Develop

```sh
npm install
npm run dev        # Vite on http://localhost:8088 + the bridge simulator on :8090
npm run typecheck  # tsc --noEmit
npm test           # Vitest (test:watch, coverage)
npm run build      # typecheck + test + pack + header
```

`npm run pack` writes `dist/index.html.gz` (JS and CSS inlined, minified,
zopfli). `npm run convert-page` turns it into `dist/screen.h` and copies it to
`esp3d/src/modules/http/screen.h`, which `handle-root.cpp` serves. Commit the
regenerated header with the change. Format with Prettier at width 160.

### Bridge simulator

`config/server.js` stands in for the board. Vite forwards every request that
is not its own to it, as if the page came from the board.

- `/login`: `admin`/`admin` and `user`/`user` (`ESP3D_AUTH=off`: no login).
- `/command`: every command of [docs/Commands.md](../docs/Commands.md), from
  `config/simboard.js`, with the firmware's answers (plain and `json`) and
  access levels. It holds `[ESP400]`'s settings with the firmware's groups,
  names and limits, so `[ESP110]`, `[ESP902]` and the others change the same
  values. Help comes from `ESP0.cpp`. It starts as a first start
  (`[ESP800]` `Setup: Enabled`); `[ESP130]`/`[ESP160]CLOSE` disconnect the
  bridge's client, `[ESP900]DISABLE` stops the UART, `[ESP444]RESET` goes back
  to the defaults, `[ESP500]LOGOUT` ends the session.
- `/updatefw`: admin only; a good upload "restarts".
- The bridges: WebSocket on 8282, telnet (raw TCP) on 2323, one client across
  both. The UART echoes each line (`echo: <line>`), or with
  `node config/server.js --uart=<host:port>` (or `ESP3D_UART`) it is a TCP
  connection, e.g. to a serial-to-TCP tool.

The tests use the same `simboard.js` behind a mock `/command`
(`test/mocks.ts`, a board already set up), so the board code runs against the
simulated firmware; `test/simboard.test.ts` checks its answers against the
firmware's. A change to a command's answer goes in both.

## Layout

| Path | What |
|---|---|
| `src/core/app.tsx` | Shell: hash router, `toast()`, `confirm()`, `ask()` |
| `src/core/board.ts` | The board model: info, settings, status, scan, restart |
| `src/core/form.tsx` | Settings form over `[ESP400]` |
| `src/core/uart.ts` | The WebSocket bridge client, line encoding |
| `src/core/esp*.ts` | `/login`, `/command`, `/updatefw` clients |
| `src/core/ui.tsx`, `icons.tsx` | Shared components and icons |
| `src/screens/*.tsx` | One component per page: `main` (Home), `serial`, `uart`, `wifi`, `ports`, `security`, `espupdate`, `espterm` (Commands), `status`, `login`, `restart` |
| `test/` | Unit tests and page tests rendered in the real app |

Pages are addressed by hash (`#/wifi?back=main`); `back=` sets where the
header's back button goes.

## Fonts

Inter and JetBrains Mono are inlined from `src/fonts/`: small subsets made by
`tools/subset_fonts.py` (only the characters the UI uses). After adding a new
symbol, regenerate them (`pip install fonttools brotli`, then
`python tools/subset_fonts.py`). Both are under the SIL Open Font License
(`src/fonts/LICENSE-*.txt`).
