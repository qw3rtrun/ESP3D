# ESP3D bridge web app

The page the bridge firmware serves at `/`: configure the ESP8266 (Wi-Fi,
ports, UART, passwords), update its firmware, and talk to the UART from the
browser. It knows nothing about what is behind the UART.

One gzipped page (about 20 KB) built with [Vite](https://vite.dev), in
TypeScript with [Preact](https://preactjs.com). Everything is inlined, and the
page uses the system's fonts: the board's network may have no internet.

## How it talks to the board

| What | How | Code |
|---|---|---|
| Login | `/login` (`handle-login.cpp`), `ESPSESSIONID` cookie | `src/core/espauth.ts` |
| Board info, settings, status, scan, restart | `/command` with `[ESP800]`, `[ESP400]`, `[ESP401]`, `[ESP420]`, `[ESP410]`, `[ESP444]` | `src/core/board.ts` (`espcmd.ts` sends) |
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
  binary frames on the WebSocket. The UART echoes each line
  (`echo: <line>`), or with `node config/server.js --uart=<host:port>` (or
  `ESP3D_UART`) it is a TCP connection, e.g. to a serial-to-TCP tool.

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
(`test/mocks.ts`, a board already set up), so the board code runs against the
simulated firmware. `test/simboard.test.ts` checks its answers against the
firmware's, and `test/server.test.ts` runs the simulator on real sockets
(Vitest project `simulator`, in Node): `/command`, and the bridges' echo,
batching, refusals and `CLOSE`. A change to a command's answer goes in both
the firmware and `simboard.js`.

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

