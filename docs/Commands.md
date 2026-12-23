# Commands

The bridge firmware runs `[ESPxxx]` commands sent to `/command` over HTTP:

```
GET /command?cmd=[ESP420]
```

Only `[ESPxxx]` commands are accepted. Anything else gets HTTP 400
(`error: only [ESPxxx] commands are accepted`): the UART belongs to the
telnet or WebSocket client, and the firmware never writes to it.

## Syntax

- Parameters follow the command, separated by spaces: `[ESP401]P=24 T=I V=9600`.
- A space or a backslash inside a value is escaped with a backslash:
  `[ESP100]My\ network`, `[ESP555]back\\slash`. A parameter (`P=`) or a
  tag (`CLOSE`) is a whole word: `[ESP130]OFF CLOSE`.
- Every answer is JSON: `{"cmd":"<id>","status":"ok"|"error","data":<answer>}`.
  `data` is a string, an object (`[ESP103]`, `[ESP111]ALL`, `[ESP800]`) or a
  list (`[ESP]`, `[ESP400]`, `[ESP410]`, `[ESP420]`, `[ESP450]`). A `json`
  parameter, which older clients add, is ignored.
- Without a parameter, a command that sets something displays the current
  value instead.

## Access

Commands use the HTTP session of `/login` (accounts `admin` and `user`;
passwords `admin` and `user` by default). `/command` refuses guests with
HTTP 401, so every command needs a login. In the tables, **user** means a
logged-in user or admin, **admin** admin only, and **user / admin** that
showing the value needs a login and changing it needs admin.

The telnet and WebSocket bridges have no login and run no commands.

## Changes and restarts

Wi-Fi (passwords included), hostname and port changes are saved and apply
after a restart (`[ESP444]RESTART`). The login passwords (`[ESP550]`,
`[ESP555]`) apply at once. UART changes (`[ESP900]`–`[ESP903]`, and the
`uart` settings of `[ESP401]`) apply at once; a connected client stays
connected.

## Commands

### Help

| Command | Access | Description |
|---|---|---|
| `[ESP](id)` | user | List of commands, or the help of one |

### Wi-Fi station (joining a network)

| Command | Access | Description |
|---|---|---|
| `[ESP100](SSID)` | user / admin | Network to join |
| `[ESP101](password)` | admin | Its password; `NOPASSWORD` for an open network. Never displayed |
| `[ESP102](DHCP/STATIC)` | user / admin | IP mode |
| `[ESP103](IP=x MSK=x GW=x DNS=x)` | user / admin | Static IP, mask, gateway, DNS |
| `[ESP104](WIFI-SETUP/OFF)` | user / admin | Fallback when the network cannot be joined: the setup access point, or nothing |
| `[ESP109](ON/OFF)` | user / admin | From the setup fallback, rejoin the network when it is back |

### Access point

| Command | Access | Description |
|---|---|---|
| `[ESP105](SSID)` | user / admin | Access point name, `ESP3D` by default |
| `[ESP106](password)` | admin | Its password (8 characters or more), `12345678` by default; `NOPASSWORD` for an open one |
| `[ESP107](IP)` | user / admin | Its IP, `192.168.0.1` by default |
| `[ESP108](channel)` | user / admin | Its channel, 1 to 14 |

### Network

| Command | Access | Description |
|---|---|---|
| `[ESP110](WIFI-STA/WIFI-AP/WIFI-SETUP/OFF)` | user / admin | Wi-Fi mode: join a network, be an access point, or be the setup access point (with a captive portal to this page) |
| `[ESP111](ALL)` | user | Current IP; `ALL` adds mask, gateway and DNS |
| `[ESP112](hostname)` | user / admin | Hostname, also `<hostname>.local` through mDNS |
| `[ESP114](ON/OFF)` | user / admin | Wi-Fi on at boot |
| `[ESP115](ON/OFF)` | user / admin | Turn Wi-Fi on or off now |
| `[ESP410]` | user | Scan for networks (up to 30) |
| `[ESP450]` | user | Other ESP3D boards found through mDNS |

### Services

| Command | Access | Description |
|---|---|---|
| `[ESP120](ON/OFF)` | user / admin | HTTP server (this page and `/command`). Turning it off locks out the web page until a reset |
| `[ESP121](port)` | user / admin | HTTP port, 80 by default |
| `[ESP130](ON/OFF/CLOSE)` | user / admin | Telnet bridge; `CLOSE` disconnects its client |
| `[ESP131](port)` | user / admin | Telnet port, 23 by default |
| `[ESP160](ON/OFF/CLOSE)` | user / admin | WebSocket bridge; `CLOSE` disconnects its client |
| `[ESP161](port)` | user / admin | WebSocket port, 8282 by default |

### Settings

| Command | Access | Description |
|---|---|---|
| `[ESP400]` | user | All settings, for the web app (below) |
| `[ESP401]P=(position) T=(type) V=(value)` | admin | Write one setting |

`[ESP400]` lists entries like:

```json
{"F":"uart/uart","P":"24","T":"I","V":"115200","H":"baud","O":[{"300":"300"},{"1200":"1200"}]}
```

| Key | Meaning |
|---|---|
| `F` | Group: `network/network`, `network/sta`, `network/ap`, `security/security`, `service/http`, `service/telnetp`, `service/websocketp`, `uart/uart` |
| `P` | Position, what `[ESP401]` takes as `P=` |
| `T` | Type: `B` byte, `I` integer, `S` string, `A` IP address |
| `V` | Value; passwords show as `********` |
| `H` | Name within the group (`baud`, `SSID`, `port`, …) |
| `R` | `"1"`: applies after a restart |
| `O` | Options, `{"label":"value"}`, when only these values are allowed |
| `S`, `M`, `MS` | Strings: max length, min length, another allowed length (0 for a password that may be empty). Numbers: max and min |

### Status and board

| Command | Access | Description |
|---|---|---|
| `[ESP420]` | user | Status: chip, memory, flash, room for an update, UART settings, UART client and byte counts, Wi-Fi, services, clients |
| `[ESP444](RESTART/RESET)` | admin | Restart; `RESET` also puts every setting back to its default |
| `[ESP800](setup=0/1)` | user | Firmware information for the web app: version, setup state, authentication, telnet and WebSocket ports, UART client, hostname, Wi-Fi mode, update over HTTP, the web app built in (`Screen`: `generic` or `marlin`, `ESP_SCREEN` in `configuration.h`). `setup=` stores the setup state |

### Login and passwords

| Command | Access | Description |
|---|---|---|
| `[ESP500](LOGOUT)` | user | Current login level; `LOGOUT` ends the HTTP session |
| `[ESP510](minutes)` | admin | Session timeout in minutes, 0 for none |
| `[ESP550](password)` | admin | Admin password, used at once. Never displayed |
| `[ESP555](password)` | user | User password, used at once; a user can change it too. Never displayed |

### UART

| Command | Access | Description |
|---|---|---|
| `[ESP900](ENABLE/DISABLE)` | user / admin | UART on or off |
| `[ESP901](baud)` | user / admin | Baud rate: 300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200 (default), 230400, 250000, 460800, 500000, 921600, 1000000, 1500000, 2000000 |
| `[ESP902](framing)` | user / admin | Data bits, parity, stop bits: `8N1` (default), `8N2`, `8E1`, `8E2`, `8O1`, `8O2`, `7N1`, `7N2`, `7E1`, `7E2`, `7O1`, `7O2` |
| `[ESP903](DEFAULT/SWAPPED/TX2)` | user / admin | Pins: `DEFAULT` TX GPIO1 / RX GPIO3; `SWAPPED` TX GPIO15 / RX GPIO13 (frees the USB serial chip's pins); `TX2` TX GPIO2 / RX GPIO3 |

## Other HTTP endpoints

| URL | Description |
|---|---|
| `/` | The web app |
| `/login` | `?USER=admin&PASSWORD=…&SUBMIT=yes` logs in (sets the `ESPSESSIONID` cookie); no parameter: the current level; `?DISCONNECT=YES` logs out |
| `/updatefw` | `POST`, multipart: firmware update (`.bin`, or `.bin.gz`), admin only. The board restarts when it succeeds |
