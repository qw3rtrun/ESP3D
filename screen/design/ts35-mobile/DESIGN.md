# TS35 mobile host screen: design spec

A phone version of the JZ-TS35 3D-printer touch-screen UI. The design source is the canvas
[TS35 mobile printer screens](https://claude.ai/artifact/RM8bjQU3H44PedduDEBsS4) (private to you).
This folder is a copy you can implement from:

| Path | What it is |
|---|---|
| `DESIGN.md` | This spec: findings, rules, tokens, components, every screen, navigation, printer commands |
| `tokens.css` / `tokens.json` | Design tokens (colors, type, spacing, radii, sizes) |
| `screens/*.dc.html` | Source of each screen: plain HTML with inline styles and a small JS class holding the state logic |
| `screens/canvas.json` | Canvas index: frame positions, titles, row grouping |

> The `.dc.html` files are the design editor's format. Their markup and inline styles are normal HTML/CSS you can copy
> straight across. `{{ name }}` is a value from the `renderVals()` method at the bottom of the file.
> `<sc-for list>` is a loop and `<sc-if value>` is a condition. They do not open on their own in a browser
> (they need the editor's `support.js`), so look at them in the canvas and read them as reference code.

---

## 1. Findings: the original TS35 UI

Source: `JZ-TS35_40_480X320Screenshots/2.ui_english/2-*.png` (40 screens, 480×320 landscape, English theme;
folders `0`–`11` are the same screens in other themes and languages) and `Introduction/Screensnap/*.png`.

| TS35 screen | Screenshot | What it does | Mobile screen |
|---|---|---|---|
| Home | 2-0 | 6 coloured tiles: Preheat, Motion, Change Filament, Tools, Print, WIFI. E0/E1/Bed temps shown in the corner of the Preheat tile | `Main` |
| Preheat | 2-1 | ABS/PLA presets, temperature graph, Nozzle and Bed on/off switches with −/+ and value; extruder switch in the header | `Preheat` |
| Number keypad | 2-2 | Full-screen value entry: −1/+1/−10/+10, digits, ±, ., backspace, confirm | `Keypad` |
| Motion | 2-3 | Round jog wheel ±X/±Y/±Z, centre Home XYZ, step 0.1/1/10/50 mm, home X/Y/Z, motors off | `Motion` |
| Extruder | 2-5 | Low/Medium/High speed, 10 mm length, extrude/retract, fast load/unload, switch extruder | `Filament` |
| WLAN list / Networking | 2-30, 2-32 | Scan for networks; when connected: "manage remotely", local IP, SN | `Network` |
| File list | 7Filelist, 2-7 | 2×2 tiles (folders/files, NEW badge), SD/USB, left/right paging | `Files` |
| Confirm print | 2-33 | "Are you sure to print?", file name, Ending Sound switch, Delete, Reservation, Yes | `Confirm` |
| Printing | 2-4, 2-36 | Status, timer, Z, file name, %, bed/E0/E1 with −/+, speed/flow/fan %, play/pause/stop, tuning; AutoOff/AutoSave indicators | `Printing` |
| Tuning | 7Tuning | Tiles: Custom, Temp, Motion, AutoOff, Exchange, Gcode, Extruder, AutoSave | `Tuning` |
| Print finished | 2-29 | File name, elapsed time, "Yes to hold on heating", Again, Delete | `Finished` |
| Recovery | 2-12 | "There's an unfinished task", file, Z/X/Y, fan/speed/flow, temps; Drop / Back / Recovery | `Recovery` |
| Tools | 2-28 | Offline, Endstop, Leveling, PowerOff, Setting, Gcode Group, Gcode, Back, About, Printer firmware | `Tools` |
| Leveling guide | 2-13, 2-14 | Bed points, "tool will move along points", next, home Z, settings | `Leveling` |
| Endstop monitor | 2-20 | X/Y/Z MIN/MAX Open/Triggered, filament runout sensors 1 and 2, auto refresh every second | `Endstops` |
| G-code echo | 8gcode-echo, 9gcode-echo-keyboard | Command field, scrolling log of sent commands and replies | `Console` |
| Control / settings | 2-8, 2-16, 2-17, 2-19, 2-21, 2-23, 2-25, 2-35 | Warning/Ending sound, AutoSave, AutoOff, Reservation, Exchange, Gcode group, endstop MIN/MAX setup, build size, delta?, language (11), screen calibration, save to EEPROM/revert | `Settings` |
| About | 2-10 | Model JZ-TS35, maker, Ver V3.0.0, SN, upgrade link | `About` |
| SD removed | 2-6 | Message only | Not drawn. Use a toast or banner |

Other facts from the repo:
- Firmware: Marlin and Repetier (README). The mobile UI assumes **Marlin** G-code.
- Update: copy `UPDATE.BIN` to an SD card, insert it into the screen, restart (`how-to-update.txt`).
- Two extruders (E0/E1) and one bed everywhere; two filament runout sensors.
- Thumbnails of G-code files are supported (`thumbnail.jpg`, `JZViewer_Thumbnails_View`).
- A Cura plugin, "WiFi Helper", sends files over Wi-Fi.
- 11 languages: 简体中文, 繁體中文, English, Русский, Español, Français, Português, Deutsch, 日本語, 한국어, Turkish.

## 2. What changed from TS35 and why

1. **Portrait phone, no scrolling.** Every screen is exactly one viewport tall. Long content is paged (files) or
   clipped to the newest lines (console log), never scrolled.
2. **One header pattern.** Back button (44×44) + title + at most one action on the right.
3. **Print comes first.** On Home, Print is the large red card. Temperatures are a readable card, not tiny corner text.
   Quick actions (Home all, Cool down, Motors off) are on Home.
4. **Tuning works while printing.** The TS35 tile menu becomes −/+ rows that apply straight away: speed, flow, fan,
   nozzle, bed, and **Z offset (babystep)**, which is new.
5. **The status of things is shown in words.** "Heating, extrusion unlocks at 180°", "Hot enough to extrude",
   "Live · 1 s", "Connected · remote control on".
6. **Leveling is guided.** A bed diagram with 5 numbered points, progress dots, and an instruction for the current corner.
7. **Endstops are easy to diagnose.** Triggered = solid orange, Open = outlined, with a tip for testing by hand.
8. **Touch targets are ≥44 px.** Main actions are 56–64 px tall and sit at the bottom, within thumb reach.
9. **Dark theme.** It keeps TS35's four tile colours as category accents (green, orange, blue, red).

## 3. Layout rules (all screens)

- Design frame **390 × 844** (iPhone 12–15). Root: `height: 100dvh; overflow: hidden; display: flex; flex-direction: column; gap: 14px`.
- Padding: **52 px top** (status bar / safe area), **16 px sides**, **28 px bottom** (home indicator).
  In code use `env(safe-area-inset-top/bottom)` with these as minimums.
- **Exactly one block per screen is flexible** (`flex: 1; min-height: 0`) and takes whatever height is left:
  the Home tile grid, the Preheat chart, the Motion jog pad, the file list, the print progress card, and so on.
  This is how each screen fits any phone height without scrolling.
- Inside the flexible block use `grid-template-rows: repeat(N, minmax(0, 1fr))` so rows shrink evenly.
- Smaller phones (≤ 667 px tall): the flexible blocks shrink first. If that is not enough, drop the secondary
  sub-labels (12 px grey lines) under tiles.
- Gaps: 14 px between sections, 8 px inside groups, 12 px between tiles.

## 4. Tokens

See `tokens.css`. Summary:

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0B0D11` | Page background |
| `--surface` | `#151920` | Cards |
| `--surface-2` | `#171B22` | Header buttons, secondary buttons |
| `--surface-3` | `#22272F` | Stepper buttons, progress tracks |
| `--line` | `#252A33` / `#2A3039` | Dividers / outlines, switch off |
| `--text` | `#EEF1F5` | Primary text |
| `--text-2` | `#C9D0DA` | Body text in cards |
| `--muted` | `#98A2B3` | Labels, sub-labels (≥ 4.5:1 on `--bg` and `--surface`) |
| `--green` | `#34C77B` | OK, connected, on, Preheat/Wi-Fi/Settings, X axis |
| `--orange` | `#F5A524` | Nozzle/hot, warnings, triggered, Motion, Y axis, main heat action |
| `--blue` | `#5B9BFF` | Bed, filament, info, Z axis |
| `--red` | `#FF5D57` | Print, stop, delete, danger |
| On-accent text | green `#07160E`, orange `#1C1302`, blue `#06101F`, red `#1A0807` | Dark text on solid accent fills |
| Tint | accent at 13–16 % opacity | Tile and chip backgrounds |

Type: **Inter** (UI) 400/500/600/700, **JetBrains Mono** 500/700 (every number: temps, coordinates, times, %, G-code).

| Role | Size / weight |
|---|---|
| Screen title (h1) | 22 / 700 (Home 24 / 700) |
| Big value | 26–28 mono 700; hero values 52 (progress) / 80 (keypad) |
| Tile label | 16–17 / 600 |
| Body / row label | 15 / 400–600 |
| Button | 15–17 / 600–700 |
| Sub-label / caption | 12 / 400, `--muted` |
| Micro label | 10–11 / 400–600 |

Radii: 9–11 (segment items, chips), 14 (header buttons, inputs, small cells), 16–18 (buttons, rows), 20–24 (cards).

Sizes: header button 44, stepper button 46–48, primary button 56, print controls 64, switch 52×30 (48×28 in lists).

## 5. Components

| Component | Spec |
|---|---|
| **Header** | 48 px tall row: back `<a>` 44×44 `--surface-2` r14 with chevron-left icon · `h1` flex 1 · optional right action (44 px tall icon or text button) |
| **Card** | `--surface`, r20, padding 14–16 |
| **Tile** (Home, Tools) | Accent tint background, r20, padding 14. Icon chip 36–40 solid accent, r11–12, dark icon. Label 16–17/600, sub 12 muted. Icon top, text at the bottom (`justify-content: space-between`) |
| **Primary button** | 56 h, r18, solid accent, on-accent text 16–17/700, optional 20 px icon |
| **Secondary button** | 52–56 h, r16–18, `--surface-2` or 1 px `--line` outline |
| **Stepper** | `[−] value [+]`: buttons 46–48 square r13–14 `--surface-3`; value 18–20 mono 700. Preheat value is an outlined box 92×48 labelled TARGET that opens the keypad |
| **Segmented control** | Track `--surface` or `--bg`, r12–14, padding 4. Item 36–44 h, r9–11; selected = `--text` background with `--bg` text; others muted |
| **Switch** | 52×30 track r15, padding 3, knob 24 white; on = green, off = `#2A3039`. Use `role="switch"` / `aria-pressed` |
| **Stat cell** | small label 11 muted over a 16 mono 700 value; `--surface` (or `--bg` inside a card) r14, padding 10×12 |
| **List row** | 50–56 h, divider `#222730`, label left, value plus chevron right |
| **Status pill** | 30 h, r10, 12/600, icon 14 or 8 px dot |
| **Progress bar** | 8 h, r4, `--surface-3` track, accent fill |
| **Progress ring** | 200 px SVG, stroke 14, track `--surface-3`; green while printing, orange when paused |

Icons are 24-grid outline icons, `stroke-width: 2`, round caps and joins, `currentColor` (Lucide style). Any Lucide-compatible
set will match: chevron-left/right, thermometer, move, disc (spool), wrench, wifi, sliders-horizontal, printer, home,
snowflake, power, play, pause, square, plus, minus, check, x, refresh-cw, history, folder, box (3D file), trash,
bell, save, terminal, layers, send, lock, zap, info, droplet, fan, gauge, clock, arrow-up/down, shuffle.

## 6. Screens

All values are example data unless they are marked as coming from TS35.

### Main (Home)
- Header: "JZ-TS35 · Marlin" caption + **h1 printer state** ("Ready to print" / "Printing 62%" / "Heating"; while the printer cannot be used: "Offline mode" / "Connecting…" / "Printer offline" / "Log in to print" / "Printer in use"). Right: **printer switch** (small, "Printer connection": on = connect to the printer, off = offline mode; starts off) + Wi-Fi button (green when connected) → Network.
- While not connected, the printer parts are faded: Preheat, Motion, Filament and Tools tiles and the Print card (40 % opacity, still links to the "Printer not connected" screen), Home all / Cool down / Motors off disabled. ESP3D and Settings stay as they are.
- Temperature card (whole card → Preheat): Nozzle 1, Nozzle 2, Bed. Each shows current temp (28 mono, orange for nozzles, blue for bed) and target ("target off" / "→ 200°"). The values are the printer's: Marlin's temperature reports (`M155 S2`, asked for on connect), or `M105` every 2 s when the firmware has no auto-report. Before the first value: grey "--°" and "reading…". The reports are not shown in the console.
- While the printer cannot be used, the link status card (as on the console, with **Log in** when needed) takes the temperature card's place.
- Print card: red, 80 h, "Print", "Choose a file from SD or USB" → Files. While a print is running, replace it with a mini progress card → Printing.
- 2×3 tile grid (flexible): Preheat, Motion, Filament, Tools, Wi-Fi, Settings.
- Quick actions row: Home all (`G28`), Cool down (`M104 S0` + `M140 S0`), Motors off (`M84`).

### Preheat
- Header action: Cool down.
- Presets (3 equal buttons, the active one solid orange): PLA 200/60, PETG 235/80, ABS 240/100. TS35 had ABS and PLA. Picking a preset sets both targets and turns both heaters on.
- Chart card (flexible): last 5 minutes, nozzle (orange) and bed (blue) lines, dashed target lines.
- Nozzle card: E1/E2 segmented control, on/off switch, "Now" temp, −/+ in steps of 5, target box → Keypad.
- Bed card: same, without the extruder control.
- Primary: "Heating to 200° / 60°" or "Start heating".
- Limits: nozzle 0–300, bed 0–120.
- Real printer: "Now" and the chart are the printer's readings (grey "--°" and "Waiting for the printer…" until the first one). The chart holds only real readings, one a second, the newest at the right edge, so a short history fills only the right part; it starts over when the printer connection drops. A target the printer already has when it connects (heating from elsewhere) becomes the remembered target.
- Nozzle count from the printer's report ("T0:"/"T1:" only with two nozzles). On a single-nozzle printer: no E1/E2 control here or on Filament, Home and Printing show one "Nozzle" cell, Cool down sends `M104 S0 T0` only.

### Keypad (Set value)
- Header: × cancel, title names the value ("Nozzle 1 target").
- Display card (flexible): "Currently 26° · target 200°", value 80 mono orange + unit, range hint (turns red when above the limit).
- Nudge row: −10, −1, +1, +10.
- 3×4 keypad of 64 px keys: 1–9, `.`, 0, ⌫ (TS35's ± key was dropped because temperatures are never negative). At most 5 digits.
- Primary: "Set target". Reuse the same screen for every numeric setting (build size, Z offset, and so on).

### Motion
- Position card: X (green) / Y (orange) / Z (blue), mono 24.
- Step segmented control: 0.1 / 1 / 10 / 50 mm (as on TS35).
- Jog area (flexible): 3×3 XY pad (+Y top, −X left, Home XY centre, +X right, −Y bottom) + 84 px Z column (+Z, Home Z, −Z).
- Bottom: Home all (red primary) + Motors off.
- Commands: `G91` + `G1 X±step F…` + `G90`; `G28 X Y`, `G28 Z`, `G28`; `M84`.
- The position is the printer's: `M114`, sent quietly (not in the console) when the page opens and after every jog or home, queued behind the move so it reports where the printer stopped (soft endstops included). Grey "--" until the first answer. The numbers change when the printer answers, not on the tap.

### Filament
- Header: E1/E2 extruder control.
- Temperature card: "Nozzle 1 198° / 200°", progress bar, status text: green "Hot enough to extrude", orange "Heating — extrusion unlocks at 170°", grey "Nozzle is cold — heat it to at least 170° to extrude" (with **Heat to 200°**), grey "Waiting for the printer's temperature" before the first reading, orange "Cold extrusion is allowed (M302 P1): take care". The limit is the firmware's `EXTRUDE_MINTEMP`, read quietly with `M302` on every connect (170°, Marlin's default, until then).
- Two large buttons (flexible): **Load** (solid blue, "Feeds filament into the nozzle") and **Unload** ("Pulls it out of the hotend"): `M701` / `M702`, lengths and speeds from the firmware (`FILAMENT_LOAD_UNLOAD_GCODES`). A firmware without them answers `Unknown command`: toast "This firmware has no load / unload (M701/M702): use Extrude and Retract".
- Manual extrude card: length 1/5/10/50 mm; speed Slow/Normal/Fast (TS35: Low/Medium/High); Retract / Extrude buttons (`T0`/`T1` on two-nozzle printers only, `M83`, `G1 E±len F…`, `M82` back to absolute E); running "Extruded this session" counter. "cold extrusion prevented" from the printer: toast "The printer refused: nozzle too cold".
- Disable Load, Unload and Extrude while the nozzle is below the minimum temperature or its temperature is not known yet.

### ESP3D settings
- Replaces the Wi-Fi tile on Home ("ESP3D", "Wi-Fi, files, update"). Settings of the ESP3D board that serves the page, and the home of what the `embedded` fallback page does.
- Board card: hostname, "ESP3D v3.0.0", IP address and Flash FS cells.
- "Network" group: Wi-Fi ▸ (SSID or "Not connected"; opens the Wi-Fi screen).
- "Access" group: Login ▸ ("Not logged in", "admin", "user" or "No login needed"; opens Log in).
- "Board" group: ESP files ▸ (flash filesystem; opens ESP files), Terminal ▸ ("[ESPxxx]"; opens ESP terminal), Firmware update ▸ (current version; opens Firmware update).
- "Screen" group: About this screen ▸ (screen version; opens About, Back comes here). About moved here from Tools: it is an offline page, and Tools needs the printer.

### ESP files
- The ESP3D board's own flash files (not the printer's SD card), through the firmware's `/files` endpoint, like the `embedded` page.
- Header: Back (at the root) or Up one folder; title "ESP files" or the folder name; Refresh.
- Current path (mono), then a "Flash used" card: used of total · %, bar (red from 90%).
- List (flexible, 5 rows per page, folders first): icon, name, "Folder" or size, chevron for folders, red trash button. A folder opens; a file opens its URL on the board in a new tab. Delete asks first (danger sheet).
- Pager as on Files.
- Footer: **New folder** (sheet with a text field) and **Upload** (blue, picks files). While uploading, the footer is a progress card ("Uploading name", %, blue bar).
- The firmware's status text ("a.txt deleted", "x already exists!") shows as a toast. If the board does not answer, the list shows an error card and the buttons are disabled; Refresh retries.


### Firmware update
- Updates the ESP3D board through the firmware's `/updatefw` endpoint, like the `embedded` page. Needs WEB_UPDATE_FEATURE (otherwise an empty card says so) and, with authentication on, an admin login.
- Current card: "ESP3D v3.0.0", "Running on <hostname>".
- "How to update" steps 1–3 (as on About), then the chosen file (name, size) and any error in red.
- Footer: **Choose .bin** / **Change file** and **Update** (blue, disabled until a file is chosen). Only `.bin` files are accepted. Update asks first.
- While sending: no Back button; the footer is a progress card ("Sending firmware · keep the board powered", %, blue bar).
- After `{"status":"ok"}` the board restarts: a card counts down 40 s ("This page reloads in 40 s") and then reloads the page; **Reload now** skips the wait.

### Log in
- Logs in to the ESP3D board through the firmware's `/login` endpoint, like the `embedded` page. The firmware has two accounts, so the account is a segmented control (**Admin** / **User**, with what each may do), not a name field.
- Password field ("Password of admin"); Enter or **Log in** (blue, footer) submits. A wrong password shows "Wrong password" in red and clears the field.
- On success: toast "Logged in as admin" and back to the screen that asked (`?back=`). `?as=user` preselects User.
- When logged in the screen is titled "Account": green card "Logged in as admin" + what the account may do, and **Log out**.
- Firmware built without authentication: an empty card "No login needed".
- Screens the board refuses (HTTP 401) offer the login: ESP files shows "Log in to see the ESP files" with **Log in**; Firmware update says "Only admin can update the firmware" with **Log in as admin**.

### ESP terminal
- Sends `[ESPxxx]` commands to the ESP3D board through the firmware's `/command` endpoint, like the `embedded` page's terminal. Printer G-code has its own Console.
- Header action: Clear.
- Log (flexible): the black console panel, mono, but it **scrolls** (answers such as `[ESP]` run to 80+ lines) and keeps the newest line in view; lines wrap at spaces. Commands in orange with `>>>`, answers in light green, `Invalid Command` and errors in light red. JSON answers are pretty-printed. Keeps the last 300 lines while the app runs, also when the screen is left.
- Quick chips 3×2, read-only commands: `[ESP]` Help, `[ESP420]` Status, `[ESP800]` Board info, `[ESP111]` IP address, `[ESP111]ALL` Network, `[ESP112]` Hostname.
- Input row as on Console (placeholder "Type a command, e.g. [ESP420]"), not upper-cased: parameters such as SSIDs are case-sensitive.
- If the board refuses (HTTP 401) the chips give way to **Log in to send commands**.
### Network (Wi-Fi)
- Sub-screen of ESP3D settings; Back goes there. The Wi-Fi icon in the Home header opens it directly, with Back to Home.
- Header action: rescan.
- Connected card (green outline): SSID, "Connected · remote control on", Local IP and Serial number cells.
- "Available networks" list (flexible, at most 5 rows of 56 px, strongest first): signal icon, name, quality/"Connected", lock. Tapping a row opens the password keyboard (not drawn).
- Hint card: send prints from Cura with the **WiFi Helper** plugin.
- States still to draw: scanning ("Scanning available WLAN…"), not connected, wrong password.

### Files (Print)
- Header action: history icon → Recovery / last job.
- Source control: SD card / USB drive.
- List (flexible, **6 rows per page**, rows share the height equally): folder rows (orange icon, "Folder · N files", chevron) and file rows (3D-box icon or thumbnail, name with ellipsis, "size · estimated time", red **NEW** badge). The last printed file is outlined in red with a play icon.
- Pager: previous / dots + "Page 1 of 3 · 16 items" / next. Swiping left/right also changes page.
- SD card removed: show an inline empty state, "SD card removed — insert a card" (TS35 2-6).

### Confirm print
- Header: back + "Start print?" + delete (red tint) → ask for confirmation, then delete.
- Preview card (flexible): the slicer thumbnail from the G-code (fallback: 3D-box drawing) with a "Slicer preview" tag.
- File name 20/700 + 3 stat cells: Est. time, Filament, Size.
- Options card: "Sound when finished" (TS35 Ending Sound), "Power off after cool-down" (TS35 AutoOff).
- Buttons: **Schedule** (TS35 Reservation) + **Start print** (red primary) → Printing.

### Printing
- Header: state line (green "Printing" / orange "Paused") + file name; Autosave and Auto-off pills.
- Progress card (flexible): ring with % and "Layer 21 of 48"; Elapsed / Remaining (green) / Z height.
- Temps row (→ Tuning): Nozzle 1, Nozzle 2, Bed. Each shows current and "of target"; an unused heater shows "off" in grey.
- Rates row (→ Tuning): Speed, Flow, Fan %.
- Controls: Stop 64×64 (red tint, **must ask for confirmation**) · Pause/Resume (flexible, white → green when paused) · Tune 64×64.
- Commands: pause `M25` (or `M0` / `M125` / `M600` depending on firmware), resume `M24`, stop `M524`.

### Tuning
- Header: "Tune print", "Applies live · 62% done", Reset.
- 6 stepper rows (62 h, coloured dot):

| Row | Step | Range | Command |
|---|---|---|---|
| Print speed | 5 % | 10–300 % | `M220 S` |
| Flow | 1 % | 50–200 % | `M221 S` |
| Part fan | 10 % | 0–100 % | `M106 S(0–255)` |
| Nozzle 1 | 5° | 0–300° | `M104 S` |
| Bed | 5° | 0–120° | `M140 S` |
| Z offset | 0.02 mm | ±2 mm | `M290 Z` (babystep) |

- 2×2 tiles (flexible): Swap filament (`M600`, TS35 Exchange), G-code → Console, Auto-off switch ("Needs power module"), Autosave switch ("Resume after outage", `M413 S1`).

### Finished
- Header: Delete file only.
- Centre (flexible): 112 px green check circle, "Print finished", file name.
- Stat cells: Total time, Filament, Layers.
- "Keep heaters on" switch (TS35 "Yes to hold on heating").
- Buttons: Print again (outline) + Done (green) → Home (heaters off unless the switch is on).

### Recovery (power loss)
- Centre block: orange lightning icon, "Unfinished print found", explanation.
- Card: file name + 62 % bar; 3×3 cells X, Y, Z, Nozzle, Bed, Fan, Speed, Flow, Elapsed (TS35 2-12 fields).
- Primary: Resume print (orange, `M1000`) · Not now · Discard (red tint, `M1000 C` / clear the recovery file).

### Tools
- 2×3 tiles (flexible): Leveling, Endstops, G-code (console), G-code groups (saved macros), Printer settings ("EEPROM values"), Power off (red, "After nozzle cools"). The TS35's Offline mode tile became the printer switch on Main; About moved to ESP3D settings.

### Leveling guide
- Header action: settings (points, Z hop, inset).
- Progress dots (current = wide orange, done = green) + "Point 2 of 5".
- Bed square (flexible, 1:1): dashed inset outline; points back-left, back-right, front-right, front-left, centre. Current = 64 px orange with a halo, done = green ✓, pending = outlined grey. "Front" tag on the bottom edge.
- Instruction card: "Slide a sheet of paper under the nozzle. Turn the knob under **the back-right corner** until the paper drags slightly."
- Buttons: Previous + Next point (the last one reads "Finish").
- Each point: `G28` once, then `G90`, `G1 Z5` → `G1 X Y` → `G1 Z0`, then quietly `M400` (wait for the moves) and `M114`. Until the printer reports the nozzle at the point, the instruction card is greyed: "Moving to **the back-right corner**… wait until the nozzle stops."
- Point positions: 14 % in from each edge of the bed the printer reports with `M211` (soft endstop maxima, asked for quietly on every connect; 220×220 until then). Printer settings › Build size shows the same values.

### Endstops
- Header pill: green "Live · 1 s" (poll `M119` every second), shown once the first report came.
- Axis card: columns MIN / MAX; rows X, Y, Z in axis colours. Triggered = solid orange box, open = outlined box with grey dot, "Not fitted" = dashed faded box for a switch the printer does not report (Marlin lists only the fitted ones), "…" before the first report.
- Runout card: the sensors the printer reports (`filament:` = Sensor 1; `filament1:`, `filament2:`…), or "None reported by the printer". The state is Marlin's raw switch state: whether "Triggered" means filament present depends on the firmware's `FIL_RUNOUT_STATE`.
- The polls are quiet (not in the console): sent when the page opens, then every second, never two at once; a report more than 5 s late is given up and asked again. `M119` typed in the console is logged and updates the page too.
- Tip card (flexible area): how to test by hand.
- Button → Printer settings (the TS35's MIN/MAX endstop setup, 2-16, is compile-time in Marlin: no EEPROM value).

### Console (G-code)
- Header action: Clear.
- Log (flexible): black panel, mono 13/1.6; **only the newest lines show** (`justify-content: flex-end; overflow: hidden`), with no scrolling. Sent commands in orange with a `>>>` prefix, replies in light green, warnings (TRIGGERED, errors) in light red. Keep the last 18 lines.
- Quick chips 3×2: G28 Home all, M114 Position, M105 Temps, M119 Endstops, M503 Settings, M115 Firmware.
- Input row: `>` prompt + text field (mono, placeholder "Type a command, e.g. G28") + orange send button. Upper-case the G-code word before sending (`m23 Benchy.gco` → `M23 Benchy.gco`: file names keep their case).
- Talks to the real printer over the printer link (ESP3D data WebSocket, plain text). Every line the printer prints goes to the log, also lines it sends on its own (temperature reports, `busy:`). One command is out at a time; chips tapped quickly queue up.
- Link status card above the log while the printer cannot be used: "Connecting to the printer…", "Printer not connected, retrying", "Another client is using the printer link", or "Log in to use the printer" with a **Log in** link (→ Log in as User, back to the console). Hidden when connected.
- A command that cannot be sent is logged in light red with the reason ("Not sent: printer not connected", "Not sent: log in to use the printer", …).

### Settings (Main tile: the screen's own)
- Offline page: the options of this screen, nothing goes to the printer. Kept in the browser (`localStorage`, key `esp3d-screen-options`), so they survive a reload; per browser, not per board.
- "Screen" group card: Warning sound, Finish sound, Auto power off ("After a print, needs the power module"), switches with sub-labels, + Language ▸ (opens a list of the 11 languages).
- Note: "The printer's own settings are under Tools › Printer settings".

### Printer settings (Tools tile: the printer's EEPROM)
- Online page. Opening it asks the printer for its settings with `M503`, quietly (not in the console); "Reading the settings from the printer…" until the answer is complete.
- One group card per Marlin title ("Steps per unit M92", "Max feedrates (units/s) M203", "Hotend PID M301"…), so it shows what this firmware has; the parameter hints Marlin puts in titles ("(P<print-accel> …)") are cut. Shown: M92, M145, M201, M203, M204, M205, M206, M207, M208, M209, M218, M301, M304, M412, M413, M851, M900. Not shown: units (G21, M149), heater targets (M104 under Auto Temp Control), volumetric mode (M200).
- A row per value: name (axis letter, or Print / Retract / Travel, Nozzle / Bed / Fan, Jerk X…; "S1 · " before it when the code is listed more than once) and the value as the printer printed it ▸. Tapping opens the Keypad ("Material heatup parameters S1 H", "M145 H · now 240.00", button **Set**); the value is sent at once (`M145 S1 H250`, in RAM) and the list is read again. No minus key: a negative value can only be moved towards 0.
- On/off settings (M209 auto-retract, M412 runout detection, M413 power-loss recovery) are switches (`S1` / `S0`). M413 also sets Tuning's Autosave.
- "Machine" group card: Build size (from `M211`, read-only), Endstops ▸ (live state).
- Footer: "Changes apply at once; saving needs EEPROM_SETTINGS in firmware" (TS35 2-17) + Revert (`M501`, then read again) + **Save to EEPROM** (green, `M500`).

### About
- Device block: JZ-TS35, "JZ 3DP Touch Screen".
- Info rows: Screen version V3.0.0, Printer firmware Marlin, Serial number, Maker (ShenZhen JiZhi Technology), Updates (github.com/miblooming): values from TS35 2-10.
- "How to update" steps 1–3 (from `how-to-update.txt`).
- Button: Restart screen.

## 7. Navigation map

```
Main ─┬─ Preheat ── Keypad
      ├─ Motion
      ├─ Filament
      ├─ ESP3D settings ─┬─ Network (Wi-Fi)
      │                  ├─ Log in
      │                  ├─ ESP files
      │                  ├─ ESP terminal
      │                  ├─ Firmware update
      │                  └─ About
      ├─ Settings
      ├─ Tools ─┬─ Leveling
      │         ├─ Endstops
      │         ├─ Console
      │         └─ Printer settings ─┬─ Keypad
      │                              └─ Endstops
      └─ Files ─┬─ Confirm ── Printing ─┬─ Tuning ── Console
                └─ Recovery ── Printing └─ (Stop) Finished ── Main / Printing (again)
```

Online pages (need the printer connected): Preheat, Keypad, Motion, Filament, Files, Confirm, Printing, Tuning, Finished, Recovery, Tools and its Leveling, Endstops, Console, Printer settings. Offline pages (screen and board): Main, ESP3D settings and its subpages, Log in, Settings, About.

The app starts in **offline mode**: no printer connection until the user turns on the printer switch on Main. If the board then asks for a password, Log in opens (account preselected: the board session's, else User, with the orange note "The printer connection needs your password.") and goes back once logged in. Only for that connect: a later prompt (expired session) shows on the status card. An online page opened before that shows "Printer not connected" (header with Back → Main, the link status card with **Connect**, a one-line note) and becomes the page once the printer is connected; it falls back to that screen while the connection is lost. Recovery on power-up waits for the printer wiring (it needs the printer's power-loss state).

Back always goes to the parent shown in each screen's header link.

## 8. Example data used in the mockups

These are placeholders to replace with live printer data: temperatures, positions, times, file sizes and durations,
Wi-Fi names ("Workshop", "Home-2.4G", …), IP 192.168.1.57, build size 220×220×250, PETG preset,
the console log. File names come from TS35 screenshots: Marble Machine, Iron Man MK6 Suit, Soldering Fingers.gcode,
OTTO_head_v3.gcode, model.gcode. SN 123456 and V3.0.0 come from TS35 2-10.

## 9. Not drawn yet

Wi-Fi password keyboard; scanning / not-connected states; language list; build size, kinematics and endstop
setup screens; G-code groups (macro editor); Stop and Delete confirmation dialogs; SD removed toast;
Heating state on Home; light theme.
