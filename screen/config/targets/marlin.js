const { EventEmitter } = require("events");

/*
 * Marlin 2.1 emulator, the UART target of the bridge simulator for the marlin
 * app (config/server.js --uart=marlin).
 *
 * Takes G-code lines (process), as the simulator splits the bridge's bytes,
 * and prints what Marlin prints, one "line" event per output line. Commands run one after the other, like Marlin's queue; each
 * ends with "ok". Slow ones say so first: G28 prints "echo:busy: processing",
 * M109 / M190 print the temperatures every second until the target is reached.
 * Heaters move toward their targets once a second; M155 / M154 turn on the
 * automatic temperature / position reports.
 *
 * The SD card holds a few files (8.3 paths, long names, a folder): M20 lists
 * them, M23 / M24 print one (the bytes read advance with the feed rate, so a
 * file takes about PRINT_SECONDS), M25 pauses, M524 aborts, M27 reports (C:
 * the file, S: auto-report), M30 deletes, and "Done printing file" ends it.
 * M1000 (power-loss recovery) has nothing saved: just ok.
 *
 * Covers what the marlin app uses; anything else answers
 * `echo:Unknown command: "<line>"` and ok, as Marlin does.
 */
const AMBIENT = 22;
const BUILD = { x: 220, y: 220, z: 250 };

const fmt = (n) => n.toFixed(2);

/**
 * EEPROM settings, as M503 lists them (Marlin 2.1): [title, code, index, values].
 * Each code changes its values (M92 X81); M500 stores them, M501 reads them back.
 */
const EEPROM = () => [
    ["Steps per unit", "M92", null, { X: 80, Y: 80, Z: 400, E: 93 }],
    ["Max feedrates (units/s)", "M203", null, { X: 300, Y: 300, Z: 5, E: 25 }],
    ["Max Acceleration (units/s2)", "M201", null, { X: 3000, Y: 3000, Z: 100, E: 10000 }],
    ["Acceleration (units/s2) (P<print-accel> R<retract-accel> T<travel-accel>)", "M204", null, { P: 3000, R: 3000, T: 3000 }],
    ["Home offset", "M206", null, { X: 0, Y: 0, Z: 0 }],
    ["Material heatup parameters", "M145", "S0", { H: 200, B: 60, F: 0 }],
    ["Material heatup parameters", "M145", "S1", { H: 240, B: 100, F: 0 }],
    ["Hotend PID", "M301", null, { P: 22.2, I: 1.08, D: 114 }],
    ["Power-Loss Recovery", "M413", null, { S: 1 }],
];
/** Temperatures as Marlin 2.1 prints them: "T:25.00 /0.00". */
const t1 = (n) => n.toFixed(2);

/** About how long the emulator takes to "print" a file at 100% speed, seconds. */
const PRINT_SECONDS = 120;

/** The card: [8.3 path, long name, bytes]. */
const CARD = () => [
    ["BENCHY~1.GCO", "benchy.gcode", 1566720],
    ["CALIBR~1.GCO", "calibration_cube.gcode", 215040],
    ["PHONES~1.GCO", "phone_stand.gcode", 1239040],
    ["MODELS/GEARSE~1.GCO", "gear_set.gcode", 2938880],
    ["MODELS/VASESP~1.GCO", "vase_spiral.gcode", 778240],
];

class Marlin extends EventEmitter {
    constructor() {
        super();
        this.heaters = { e0: { current: AMBIENT, target: 0 }, e1: { current: AMBIENT, target: 0 }, bed: { current: AMBIENT, target: 0 } };
        this.pos = { x: 0, y: 0, z: 0, e: 0 };
        this.homed = false;
        this.relative = false;
        this.relativeE = false;
        this.tool = 0;
        this.feed = 100;
        this.flow = 100;
        this.fan = 0;
        this.reportTemps = 0; // seconds, M155
        this.reportPos = 0; // seconds, M154
        this.queue = [];
        this.busy = false;
        this.seconds = 0;
        this.timer = setInterval(() => this.tick(), 1000);
        this.eeprom = EEPROM();
        this.card = { mounted: true, files: CARD(), open: null, printing: false, pos: 0, report: 0 };
        this.stored = JSON.stringify(this.eeprom);
    }

    stop() {
        clearInterval(this.timer);
    }

    /** One line of G-code, as the board forwards it. */
    process(line) {
        // Drop line numbers, checksums and comments: "N12 G28*45 ; home"
        const cmd = String(line)
            .replace(/;.*$/, "")
            .trim()
            .replace(/\*\d+$/, "")
            .replace(/^N\d+\s+/i, "")
            .trim();
        if (!cmd) return;
        this.queue.push(cmd);
        this.next();
    }

    say(...lines) {
        for (const l of lines) this.emit("line", l);
    }

    next() {
        if (this.busy || !this.queue.length) return;
        this.busy = true;
        const cmd = this.queue.shift();
        const done = (ok = "ok") => {
            this.say(ok);
            this.busy = false;
            this.next();
        };
        const r = this.run(cmd);
        if (r && typeof r.then === "function") r.then(() => done());
        else done((r && r.ok) || "ok");
    }

    /**
     * Runs one command. Returns null when done, a promise for the slow ones,
     * or { ok: "ok ..." } when the answer goes on the ok line.
     */
    run(cmd) {
        const [code, ...rest] = cmd.split(/\s+/);
        const word = (letter) => {
            const w = rest.find((r) => r[0] && r[0].toUpperCase() === letter);
            return w === undefined ? undefined : w.length > 1 ? Number(w.slice(1)) : NaN;
        };
        const has = (letter) => rest.some((r) => r[0] && r[0].toUpperCase() === letter);
        const heater = (bed) => (bed ? this.heaters.bed : this.heaters[`e${word("T") === 1 ? 1 : word("T") === 0 ? 0 : this.tool}`]);

        switch (code.toUpperCase()) {
            case "G0":
            case "G1": {
                for (const a of ["x", "y", "z"]) {
                    const v = word(a.toUpperCase());
                    if (v === undefined || Number.isNaN(v)) continue;
                    const max = BUILD[a];
                    this.pos[a] = Math.min(max, Math.max(0, this.relative ? this.pos[a] + v : v));
                }
                const e = word("E");
                if (e !== undefined && !Number.isNaN(e)) {
                    const h = this.heaters[`e${this.tool}`];
                    if (h.current < 170) {
                        this.say("echo: cold extrusion prevented");
                    } else this.pos.e = this.relativeE || this.relative ? this.pos.e + e : e;
                }
                return null;
            }
            case "G28": {
                const all = !has("X") && !has("Y") && !has("Z");
                for (const a of ["x", "y", "z"]) if (all || has(a.toUpperCase())) this.pos[a] = 0;
                this.homed = true;
                return this.busyFor(2);
            }
            case "G29":
                this.say("echo:Bed leveling is not simulated");
                return null;
            case "G90":
                this.relative = false;
                return null;
            case "G91":
                this.relative = true;
                return null;
            case "M82":
                this.relativeE = false;
                return null;
            case "M83":
                this.relativeE = true;
                return null;
            case "G92":
                for (const a of ["x", "y", "z", "e"]) {
                    const v = word(a.toUpperCase());
                    if (v !== undefined && !Number.isNaN(v)) this.pos[a] = v;
                }
                return null;
            case "G4":
                return this.busyFor((word("S") || 0) + (word("P") || 0) / 1000);
            case "T0":
            case "T1":
                this.tool = Number(code[1]);
                this.say(`echo:Active Extruder: ${this.tool}`);
                return null;
            case "M104":
            case "M109":
            case "M140":
            case "M190": {
                const bed = code.toUpperCase() === "M140" || code.toUpperCase() === "M190";
                const h = heater(bed);
                const s = word("S");
                if (s !== undefined && !Number.isNaN(s)) h.target = Math.max(0, s);
                if (code.toUpperCase() === "M109" || code.toUpperCase() === "M190") return this.heatUp(h, bed);
                return null;
            }
            case "M105":
                return { ok: "ok " + this.temps() }; // Marlin puts the report on the ok line
            case "M155":
                this.reportTemps = Math.max(0, word("S") || 0);
                return null;
            case "M154":
                this.reportPos = Math.max(0, word("S") || 0);
                return null;
            case "M114":
                this.say(this.position());
                return null;
            case "M115":
                this.say(
                    "FIRMWARE_NAME:Marlin 2.1.2.1 (ESP3D simulator) SOURCE_CODE_URL:github.com/MarlinFirmware/Marlin PROTOCOL_VERSION:1.0 MACHINE_TYPE:JZ-TS35 EXTRUDER_COUNT:2 UUID:cede2a2f-41a2-4748-9b12-c55c62f367ff",
                    "Cap:SERIAL_XON_XOFF:0",
                    "Cap:BINARY_FILE_TRANSFER:0",
                    "Cap:EEPROM:1",
                    "Cap:VOLUMETRIC:1",
                    "Cap:AUTOREPORT_POS:1",
                    "Cap:AUTOREPORT_TEMP:1",
                    "Cap:PROGRESS:0",
                    "Cap:PRINT_JOB:1",
                    "Cap:AUTOLEVEL:0",
                    "Cap:RUNOUT:1",
                    "Cap:Z_PROBE:0",
                    "Cap:LEVELING_DATA:0",
                    "Cap:BUILD_PERCENT:1",
                    "Cap:SOFTWARE_POWER:1",
                    "Cap:TOGGLE_LIGHTS:0",
                    "Cap:CASE_LIGHT_BRIGHTNESS:0",
                    "Cap:EMERGENCY_PARSER:1",
                    "Cap:HOST_ACTION_COMMANDS:1",
                    "Cap:PROMPT_SUPPORT:1",
                    "Cap:SDCARD:1",
                    "Cap:MULTI_VOLUME:0",
                    "Cap:REPEAT:0",
                    "Cap:SD_WRITE:1",
                    "Cap:AUTOREPORT_SD_STATUS:1",
                    "Cap:LONG_FILENAME:1",
                    "Cap:LFN_WRITE:0",
                    "Cap:CUSTOM_FIRMWARE_UPLOAD:0",
                    "Cap:EXTENDED_M20:1",
                    "Cap:THERMAL_PROTECTION:1",
                    "Cap:MOTION_MODES:0",
                    "Cap:ARCS:1",
                    "Cap:BABYSTEPPING:1",
                    "Cap:CHAMBER_TEMPERATURE:0",
                    "Cap:COOLER_TEMPERATURE:0",
                    "Cap:MEATPACK:0",
                    "Cap:CONFIG_EXPORT:0"
                );
                return null;
            case "M119":
                this.say(
                    "Reporting endstop status",
                    `x_min: ${this.pos.x === 0 ? "TRIGGERED" : "open"}`,
                    `y_min: ${this.pos.y === 0 ? "TRIGGERED" : "open"}`,
                    `z_min: ${this.pos.z === 0 ? "TRIGGERED" : "open"}`,
                    "filament: open"
                );
                return null;
            case "M106":
                this.fan = Math.min(255, Math.max(0, word("S") === undefined ? 255 : word("S")));
                return null;
            case "M107":
                this.fan = 0;
                return null;
            case "M220":
                if (has("S")) this.feed = word("S");
                else this.say(`FR:${this.feed}%`);
                return null;
            case "M221":
                if (has("S")) this.flow = word("S");
                else this.say(`echo:E${this.tool} Flow: ${this.flow}%`);
                return null;
            case "M18":
            case "M84":
                this.homed = false;
                return null;
            case "M211":
                // as Marlin 2.1 prints it
                this.say("  M211 S1 ; ON", `  Min:  X0.00 Y0.00 Z0.00   Max:  X${fmt(BUILD.x)} Y${fmt(BUILD.y)} Z${fmt(BUILD.z)}`);
                return null;
            case "M302":
                this.say("echo:Cold extrudes are disabled (min temp 170C)");
                return null;
            case "M400":
                return null;
            case "M500":
                this.stored = JSON.stringify(this.eeprom);
                this.say("echo:Settings Stored (705 bytes; crc 51242)");
                return null;
            case "M501":
                this.eeprom = JSON.parse(this.stored);
                this.say("echo:V86 stored settings retrieved (705 bytes; crc 51242)");
                return null;
            case "M503": {
                const out = ["echo:; Linear Units:", "echo:  G21 ; (mm)"];
                let title = "";
                for (const [t, c, index, values] of this.eeprom) {
                    if (t !== title) out.push(`echo:; ${(title = t)}:`);
                    const v = Object.entries(values).map(([l, n]) => l + (c === "M413" || (c === "M145" && l === "F") ? n : fmt(n)));
                    out.push(`echo:  ${c}${index ? " " + index : ""} ${v.join(" ")}`);
                }
                this.say(...out);
                return null;
            }
            case "M20": {
                const c = this.card;
                if (!c.mounted) return (this.say("echo:No media"), null);
                this.say(
                    "Begin file list",
                    ...c.files.map(([path, long, size]) => (has("L") ? `${path} ${size} ${long}` : `${path} ${size}`)),
                    "End file list"
                );
                return null;
            }
            case "M21":
                this.card.mounted = true;
                this.say("echo:SD card ok");
                return null;
            case "M22":
                this.card = { ...this.card, mounted: false, open: null, printing: false };
                this.say("echo:SD card released");
                return null;
            case "M23": {
                const name = rest.join(" ");
                const f = this.card.mounted && this.card.files.find(([path, long]) => path.toUpperCase() === name.toUpperCase() || long === name);
                if (!f) return (this.say(`echo:open failed, File: ${name}.`), null);
                this.card.open = f;
                this.card.pos = 0;
                this.say(`echo:Now fresh file: ${f[0]}`, `File opened: ${f[0]} Size: ${f[2]}`, "File selected");
                return null;
            }
            case "M24":
                if (this.card.open) this.card.printing = true;
                return null;
            case "M25":
                this.card.printing = false;
                return null;
            case "M524":
                if (this.card.open) this.say("echo:Print aborted");
                this.card.open = null;
                this.card.printing = false;
                return null;
            case "M27": {
                const c = this.card;
                if (has("C")) return (this.say(`Current file: ${c.open ? `${c.open[0]} ${c.open[1]}` : "(no file)"}`), null);
                if (has("S")) return ((c.report = word("S") || 0), null);
                this.say(this.sdStatus());
                return null;
            }
            case "M30": {
                const name = rest.join(" ");
                const i = this.card.files.findIndex(([path]) => path.toUpperCase() === name.toUpperCase());
                if (i < 0 || this.card.open === this.card.files[i]) return (this.say(`Deletion failed, File: ${name}.`), null);
                this.card.files.splice(i, 1);
                this.say(`File deleted:${name}`);
                return null;
            }
            case "M1000":
                return null;
            case "M413": {
                // power-loss recovery (an M503 setting): S sets it, alone it reports like Marlin
                const plr = this.eeprom.find(([, c]) => c === "M413");
                if (has("S")) plr[3].S = word("S") ? 1 : 0;
                else this.say("echo:; Power-loss recovery:", `echo:  M413 S${plr[3].S}`);
                return null;
            }
            case "M300": // a beep: the emulator has no speaker
                return null;
            case "M81":
                this.say("echo:Power off (simulated)");
                return null;
            default: {
                // a setting of M503: change the values given
                const c = code.toUpperCase();
                const set = this.eeprom.filter(([, sc, index]) => sc === c && (!index || rest.includes(index)));
                if (set.length === 1) {
                    for (const l of Object.keys(set[0][3])) if (has(l) && !Number.isNaN(word(l))) set[0][3][l] = word(l);
                    return null;
                }
                this.say(`echo:Unknown command: "${cmd}"`);
                return null;
            }
        }
    }

    temps() {
        const h = this.heaters;
        return (
            `T:${t1(h[`e${this.tool}`].current)} /${t1(h[`e${this.tool}`].target)} B:${t1(h.bed.current)} /${t1(h.bed.target)} ` +
            `T0:${t1(h.e0.current)} /${t1(h.e0.target)} T1:${t1(h.e1.current)} /${t1(h.e1.target)} @:0 B@:0 @0:0 @1:0`
        );
    }

    position() {
        const p = this.pos;
        return `X:${fmt(p.x)} Y:${fmt(p.y)} Z:${fmt(p.z)} E:${fmt(p.e)} Count X:${Math.round(p.x * 80)} Y:${Math.round(p.y * 80)} Z:${Math.round(p.z * 400)}`;
    }

    /** Waits n seconds, saying "busy" every second like Marlin's host keepalive. */
    busyFor(seconds) {
        return new Promise((resolve) => {
            let left = Math.ceil(seconds);
            if (left <= 0) return resolve();
            const step = () => {
                if (left-- <= 0) return resolve();
                this.say("echo:busy: processing");
                setTimeout(step, 1000);
            };
            step();
        });
    }

    /** M109 / M190: report every second until within a degree of the target. */
    heatUp(h, bed) {
        return new Promise((resolve) => {
            const step = () => {
                if (Math.abs(h.current - h.target) < 1) return resolve();
                const t = this.heaters;
                this.say(bed ? `T:${t1(t.e0.current)} E:0 B:${t1(h.current)}` : `T:${t1(h.current)} E:${this.tool} W:?`);
                setTimeout(step, 1000);
            };
            step();
        });
    }

    sdStatus() {
        const c = this.card;
        return c.open ? `SD printing byte ${Math.floor(c.pos)}/${c.open[2]}` : "Not SD printing";
    }

    tick() {
        this.seconds++;
        const c = this.card;
        if (c.printing && c.open) {
            c.pos = Math.min(c.open[2], c.pos + ((c.open[2] / PRINT_SECONDS) * this.feed) / 100);
            if (c.pos >= c.open[2]) {
                this.say("Done printing file");
                c.open = null;
                c.printing = false;
            }
        }
        if (c.report && this.seconds % c.report === 0) this.say(this.sdStatus());
        for (const [id, h] of Object.entries(this.heaters)) {
            const goal = h.target > 0 ? h.target : AMBIENT;
            const diff = goal - h.current;
            const rate = id === "bed" ? 0.05 : 0.08;
            h.current += Math.sign(diff) * Math.min(Math.abs(diff), Math.max(0.3, Math.abs(diff) * rate));
        }
        if (this.reportTemps && this.seconds % this.reportTemps === 0) this.say(" " + this.temps());
        if (this.reportPos && this.seconds % this.reportPos === 0) this.say(this.position());
    }
}

module.exports = { Marlin };
