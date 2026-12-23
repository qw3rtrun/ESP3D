# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

ESP3D minimal (branch `3.X-minimal`): a hard fork of ESP3D 3.x cut down to an ESP8266/ESP8285 UART bridge. Telnet (raw TCP) and WebSocket clients get the UART's bytes as they are, one client at a time; a web app at `/` configures the board (one app per UART target, one linked in); `/command` runs `[ESPxxx]` commands; there is a setup access point with a captive portal, mDNS, and firmware update over HTTP. The firmware never parses the UART stream and never writes its own text to it. No ESP32, no filesystem, no SD, no printer support in the firmware: do not bring those back (the marlin web app speaks G-code over the bridge like any client; the firmware stays byte-transparent). User docs: `README.md`, `docs/Commands.md`, `screen/README.md`. The version is in `esp3d/src/include/esp3d_version.h`.

## Build

PlatformIO (`platformio.ini`, `src_dir = esp3d`, `build_dir = .pioenvs`, the only bundled library is `libraries/arduinoWebSockets-2.6.1`). Arduino IDE builds go through `esp3d/esp3d.ino`.

```sh
pio run -e esp01_1m              # default; also esp01_512k, esp8285_1m, esp12_4m
pio run -e esp01_1m -t upload
pio device monitor -e esp01_1m   # 115200
```

- Every env uses a flash layout without a filesystem (`eagle.flash.1m.ld`, `eagle.flash.4m.ld`, `eagle.flash.512k.ld`). An update over HTTP writes the new image into the free sketch space, so `firmware.bin` must stay under half of it, minus a sector: about 510 KB on 1 MB boards (`ESP3DHal::maxUpdateSize()`). It is about 402 KB with the generic web app and 444 KB with Marlin's (402,496 and 443,936 B on esp01_1m, December 2026; within 100 B on the other boards); CI (`.github/workflows/build.yml`) builds every env with each app and fails above the limit. `esp01_512k` (499,696 B of sketch space) has no room for an update: `maxUpdateSize()` is 0 there, `[ESP800]` says `WebUpdate: Disabled`, and CI only checks that the image fits. Check the size after any change that adds code.
- `tools/no_float_io.py` drops the core's forced printf/scanf float support (about 17 KB): `%f` prints nothing, format numbers as integers.
- There are no firmware unit tests. Check a change by building `esp01_1m` and `esp12_4m`; another web app: `PLATFORMIO_BUILD_FLAGS=-DESP_SCREEN=SCREEN_MARLIN pio run -e esp01_1m`.
- Formatting: `python tools/format_sources.py` (clang-format, Google style) for `esp3d/`.
- Per-board UART defaults: build flags `-DDEFAULT_BAUD_RATE=…` and `-DDEFAULT_SERIAL_PINS=ESP_SERIAL_PINS_DEFAULT|SWAPPED|TX2`.

## Configuration

Compile-time options are few and live in `esp3d/configuration.h`: a station to join on first boot (`STATION_WIFI_SSID`/`PASSWORD`, otherwise the board starts in setup AP mode), the web app at `/` (`ESP_SCREEN`: `SCREEN_GENERIC` or `SCREEN_MARLIN`, values in `esp3d_defines.h`, `#ifndef` so a build flag can set it), `SERIAL_RX_BUFFER_SIZE`, the mDNS model strings, `ESP_ACCESS_CONTROL_ALLOW_ORIGIN`, and the debug log (`ESP_LOG_FEATURE` = `LOG_OUTPUT_SERIAL0` (shares the bridge UART) or `LOG_OUTPUT_SERIAL1` (TX on GPIO2), with `ESP3D_LOG_LEVEL`). The feature `#if`s of upstream ESP3D are gone: every module is always built.

- `include/esp3d_config.h` is the header every source includes: `esp3d_defines.h`, `configuration.h`, then hal, log, sanity, version.
- `include/esp3d_sanity.h`: `#error`/`#warning` checks (ESP8266 only, a known `ESP_SCREEN`, log warnings).
- Logging: `esp3d_log` / `esp3d_log_d` / `esp3d_log_e` (`core/esp3d_log.h`) compile to nothing unless `ESP_LOG_FEATURE` is set.

## Architecture

`esp3d.ino` creates one `Esp3D` (`core/esp3d.cpp`). `begin()`: HAL, settings (reset and restart if invalid), authentication, the UART (`modules/serial`), then the network if Wi-Fi is on at boot. `handle()`: `uart_bridge.handle()` and `NetConfig::handle()`.

**UART bridge (`modules/bridge/uart_bridge.*`, global `uart_bridge`).** Owns the UART and its one client (`BridgeClient::none/telnet/websocket`): `claim()`/`release()`, `toUart()` from the owner, and in `handle()` reads the UART into a 512-byte buffer and flushes it to the owner every 5 ms or when full. Bytes with no owner are dropped. It counts bytes both ways for `[ESP420]`.
- `modules/telnet/telnet_server.*` (`telnet_server`): raw TCP, one client, keepalive; a refused client gets an error line and is closed.
- `modules/websocket/websocket_server.*` (`websocket_data_server`): arduinoWebSockets, one client; text and binary frames go to the UART, UART bytes go back as binary frames; a refused client gets one text frame (`error: …`) and is disconnected.
- `modules/serial/serial_service.*` (`esp3d_serial_service`): baud, framing (an ESP8266 `SerialConfig` byte, 8N1 = 28) and pins (default GPIO1/3, swapped GPIO15/13 with `Serial.swap()`, TX on GPIO2); `applySettings()` applies changes at once.

**Commands (`core/esp3d_commands.*`, global `esp3d_commands`).** Only HTTP `/command` (`http/handlers/handle-command.cpp`) feeds it, and only with `[ESPxxx]`; anything else gets HTTP 400. `execute_internal_command()` dispatches by number to `ESPxxx()`, one file per command in `core/commands/ESPxxx.cpp`. Answers are always JSON (`{"cmd","status","data"}`, no plain-text mode), as `ESP3DMessage`s (`core/esp3d_message.h`) that `dispatch()` sends to the HTTP server only (`ESP3DClientType` is `no_client/http/command`); whoever consumes a message deletes it. Helpers: `get_param` (values escape spaces and backslashes with `\`), `has_param`, `hasTag`, `get_clean_param`, `dispatchAnswer`, `dispatchSetting`, `dispatchKeyValue`, `dispatchIdValue`; JSON string values go through `esp3d_string::jsonEscape`. A new command needs a `case` in `execute_internal_command`, a declaration in the header, `ESPxxx.cpp`, its line in the `[ESP]` help (`ESP0.cpp`), and `docs/Commands.md`.

**Settings (`core/esp3d_settings.*`).** One table, `ESP3DSettingsData[]`: offset (`ESP_*` in `include/esp3d_defines.h`), type, size, default. EEPROM of 512 bytes; the version string `ESP3DM1` at offset 0 resets everything when it changes, so change it when the layout changes. Access through the static `ESP3DSettings::read*/write*`; validation in `isValid*Setting`. `[ESP400]` lists the settings for the web app (group `F` + name `H` identify each one there, keep them stable), `[ESP401]` writes one.

**Network.** `modules/wifi` (station, AP, setup AP and the station fallback), `modules/network` (`NetConfig`, `netservices.cpp` starts mDNS, the captive DNS in setup mode, HTTP, telnet, WebSocket), `modules/mDNS`, `modules/authentication` (HTTP sessions from `/login` or `pwd=`; levels guest/user/admin; the bridges have none).

**HTTP (`modules/http`).** `/` serves the web app from `screens/<app>.h`, the one `ESP_SCREEN` selects (`handle-root.cpp`; `[ESP800]` reports it as `Screen`); `/command`, `/login`, `/updatefw` (`upload-updatefw.cpp` writes the image, `handle-updatefw.cpp` reports and restarts); unknown paths redirect to `/` in setup mode (captive portal), else 404.

**HAL.** `core/esp3d_hal.*`: `begin`, `wait`, `getChipID`, `arduinoVersion`, `maxUpdateSize`.

## Web apps (`screen/`)

Vite + Preact + TypeScript, one app per UART target in `screen/apps/<app>`, each one gzipped page: `generic` (any device, about 20 KB) is the base, `marlin` (Marlin 3D printer, about 60 KB with its two embedded fonts) imports generic's code as `@generic/...` (core, shell, UI, `style.css`, the board pages; its board hub is generic's `boardHub()` at route `esp`, without the raw serial terminal since the printer link owns the UART) and adds the printer's pages, `core/link.ts` (G-code over generic's `uart.ts`, one command per `ok`) and `core/printer.ts`. Do not copy generic code into another app; extend it. The app is Vite's mode (`--mode marlin`). `npm run build` type-checks, tests, packs every app and regenerates every `esp3d/src/modules/http/screens/<app>.h` (do not hand-edit them; commit them with the web change, CI fails when one is stale); `build:<app>` does one. `npm run dev` runs generic with the bridge simulator (`config/server.js`: `/command`, `/login`, `/updatefw` and both bridges; commands in `config/simboard.js`, which the tests also use), `npm run dev:marlin` the marlin app with the Marlin emulator behind the UART (`--uart=marlin`, `config/targets/marlin.js`). `simboard.js` mirrors `core/commands/ESPxxx.cpp` answer for answer, so a change to a command goes in both; `test/server.test.ts` runs the simulator on real sockets; each app is a Vitest project with its tests in `apps/<app>/test`. The settings pages are one form over `[ESP400]`, so a new setting shows in the app by adding it to `ESP400.cpp`, `simboard.js` and a page's field list. Format with Prettier at width 160. Details in `screen/README.md`.
