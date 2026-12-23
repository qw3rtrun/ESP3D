const fs = require("fs");
const path = require("path");

/*
 * The firmware's [ESPxxx] commands (docs/Commands.md), answered like
 * core/commands/ESPxxx.cpp: same access levels, same checks, same answer
 * text byte for byte (core/esp3d_commands.cpp builds the JSON by hand, and so
 * does this file). Used by the simulator (server.js) and by
 * the tests (test/mocks.ts).
 *
 * The board has settings (what [ESP400] lists, what survives a restart) and a
 * running state taken from them at boot: the bridges' ports and the Wi-Fi
 * mode. Like on the board, a port or [ESP130]OFF changes the setting only,
 * and [ESP800]/[ESP420] report what runs until the next restart.
 */
const VERSION = "3.0.0-minimal";

// ----------------------------------------------------------- flash

/** esp3d_string::formatBytes */
function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const [unit, div] = bytes >= 1024 ** 3 ? ["GB", 1024 ** 3] : bytes >= 1024 ** 2 ? ["MB", 1024 ** 2] : ["KB", 1024];
    const hundredths = Math.floor((bytes * 100 + div / 2) / div);
    return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")} ${unit}`;
}

/*
 * The simulated board is always a 1 MB one (eagle.flash.1m.ld: the sketch
 * space ends at _FS_start, 0xFB000) running the generic app's image, about
 * 402 KB.
 */
const FLASH_SIZE = 1024 * 1024;
const SKETCH_SPACE = 0xfb000;
const SKETCH_SIZE = 402 * 1024;
const SECTOR = 0x1000;

/** ESP3DHal::maxUpdateSize, over ESP.getFreeSketchSpace() */
function maxUpdateSize() {
    const free = SKETCH_SPACE - Math.ceil(SKETCH_SIZE / SECTOR) * SECTOR;
    const size = free > SECTOR ? Math.floor((free - SECTOR) / SECTOR) * SECTOR : 0;
    return size >= SKETCH_SIZE ? size : 0;
}

// ----------------------------------------------------------- settings

const yesNo = [{ no: "0" }, { yes: "1" }];
const BAUDS = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000, 921600, 1000000, 1500000, 2000000];
// SupportedSerialFramings: SerialConfig values of the ESP8266 core
const FRAMINGS = [
    ["8N1", 0x1c],
    ["8N2", 0x3c],
    ["8E1", 0x1e],
    ["8E2", 0x3e],
    ["8O1", 0x1f],
    ["8O2", 0x3f],
    ["7N1", 0x18],
    ["7N2", 0x38],
    ["7E1", 0x1a],
    ["7E2", 0x3a],
    ["7O1", 0x1b],
    ["7O2", 0x3b],
];
const PIN_NAMES = ["DEFAULT", "SWAPPED", "TX2"];

/** [ESP400]'s list, same order, groups and names (core/commands/ESP400.cpp). */
const SETTINGS = [
    { F: "network/network", P: 60, T: "S", V: "esp3d", H: "hostname", S: 32, M: 1, MS: 1, R: 1 },
    { F: "network/network", P: 8, T: "B", V: "1", H: "radio mode", O: [{ none: "0" }, { sta: "1" }, { ap: "2" }, { setup: "5" }], R: 1 },
    { F: "network/network", P: 9, T: "B", V: "1", H: "radio_boot", O: yesNo, R: 1 },
    { F: "network/sta", P: 93, T: "S", V: "Workshop", H: "SSID", S: 32, M: 1, MS: 1, R: 1 },
    { F: "network/sta", P: 126, T: "S", V: "secret12", H: "pwd", S: 64, M: 8, MS: 0, R: 1 },
    { F: "network/sta", P: 12, T: "B", V: "1", H: "ip mode", O: [{ static: "0" }, { dhcp: "1" }], R: 1 },
    { F: "network/sta", P: 40, T: "A", V: "192.168.1.57", H: "ip", R: 1 },
    { F: "network/sta", P: 48, T: "A", V: "192.168.1.1", H: "gw", R: 1 },
    { F: "network/sta", P: 44, T: "A", V: "255.255.255.0", H: "msk", R: 1 },
    { F: "network/sta", P: 52, T: "A", V: "192.168.1.1", H: "DNS", R: 1 },
    { F: "network/sta", P: 10, T: "B", V: "5", H: "sta fallback mode", O: [{ none: "0" }, { setup: "5" }], R: 1 },
    { F: "network/sta", P: 11, T: "B", V: "1", H: "sta fallback retry", O: yesNo, R: 1 },
    { F: "network/ap", P: 191, T: "S", V: "ESP3D", H: "SSID", S: 32, M: 1, MS: 1, R: 1 },
    { F: "network/ap", P: 224, T: "S", V: "12345678", H: "pwd", S: 64, M: 8, MS: 0, R: 1 },
    { F: "network/ap", P: 56, T: "A", V: "192.168.0.1", H: "ip", R: 1 },
    { F: "network/ap", P: 13, T: "B", V: "11", H: "channel", O: Array.from({ length: 14 }, (_, i) => ({ [i + 1]: String(i + 1) })), R: 1 },
    { F: "security/security", P: 289, T: "S", V: "admin", H: "adm pwd", S: 20, M: 0, R: 1 },
    { F: "security/security", P: 310, T: "S", V: "user", H: "user pwd", S: 20, M: 0, R: 1 },
    { F: "security/security", P: 17, T: "B", V: "3", H: "session timeout", S: 255, M: 0, R: 1 },
    { F: "service/http", P: 14, T: "B", V: "1", H: "enable", O: yesNo, R: 1 },
    { F: "service/http", P: 28, T: "I", V: "80", H: "port", S: 65535, M: 1, R: 1 },
    { F: "service/telnetp", P: 15, T: "B", V: "1", H: "enable", O: yesNo, R: 1 },
    { F: "service/telnetp", P: 32, T: "I", V: "2323", H: "port", S: 65535, M: 1, R: 1 },
    { F: "service/websocketp", P: 16, T: "B", V: "1", H: "enable", O: yesNo, R: 1 },
    { F: "service/websocketp", P: 36, T: "I", V: "8282", H: "port", S: 65535, M: 1, R: 1 },
    { F: "uart/uart", P: 24, T: "I", V: "115200", H: "baud", O: BAUDS.map((b) => ({ [b]: String(b) })) },
    { F: "uart/uart", P: 19, T: "B", V: "28", H: "framing", O: FRAMINGS.map(([l, v]) => ({ [l]: String(v) })) },
    { F: "uart/uart", P: 20, T: "B", V: "0", H: "pins", O: [{ "TX GPIO1 RX GPIO3": "0" }, { "TX GPIO15 RX GPIO13": "1" }, { "TX GPIO2 RX GPIO3": "2" }] },
];
/** Settings [ESP400] does not list, which [ESP401] still writes (esp3d_defines.h). */
const HIDDEN_SETTINGS = [
    { F: "", P: 0, T: "S", V: "ESP3DM1", H: "version", S: 7 },
    { F: "", P: 18, T: "B", V: "0", H: "setup" },
];
const P = {
    radioMode: 8,
    radioBoot: 9,
    fallbackMode: 10,
    fallbackRetry: 11,
    ipMode: 12,
    apChannel: 13,
    httpOn: 14,
    telnetOn: 15,
    websocketOn: 16,
    sessionTimeout: 17,
    setup: 18,
    framing: 19,
    pins: 20,
    baud: 24,
    httpPort: 28,
    telnetPort: 32,
    websocketPort: 36,
    staIp: 40,
    staMask: 44,
    staGateway: 48,
    staDns: 52,
    apIp: 56,
    hostname: 60,
    staSsid: 93,
    staPassword: 126,
    apSsid: 191,
    apPassword: 224,
    adminPassword: 289,
    userPassword: 310,
};
const PASSWORDS = [P.staPassword, P.apPassword, P.adminPassword, P.userPassword];
const HIDDEN_PASSWORD = "********";

const onOff = (v) => v === 0 || v === 1;
const port = (v) => v >= 1 && v <= 65535;
/** ESP3DSettings::isValidByteSetting */
const BYTE_OK = {
    [P.radioMode]: (v) => [0, 1, 2, 5].includes(v),
    [P.radioBoot]: onOff,
    [P.fallbackMode]: (v) => v === 0 || v === 5,
    [P.fallbackRetry]: onOff,
    [P.ipMode]: onOff,
    [P.apChannel]: (v) => v >= 1 && v <= 14,
    [P.httpOn]: onOff,
    [P.telnetOn]: onOff,
    [P.websocketOn]: onOff,
    [P.sessionTimeout]: () => true,
    [P.setup]: onOff,
    [P.framing]: (v) => FRAMINGS.some(([, c]) => c === v),
    [P.pins]: (v) => v <= 2,
};
/** ESP3DSettings::isValidIntegerSetting */
const INT_OK = { [P.baud]: (v) => BAUDS.includes(v), [P.httpPort]: port, [P.telnetPort]: port, [P.websocketPort]: port };
/** ESP3DSettings::isValidStringSetting, after the length and printable checks */
const STRING_OK = {
    0: (v) => v === "ESP3DM1",
    [P.hostname]: (v) => /^[A-Za-z0-9-]+$/.test(v),
    [P.staSsid]: (v) => v.length >= 1,
    [P.apSsid]: (v) => v.length >= 1,
    [P.adminPassword]: (v) => v.length >= 1 && !v.includes(" "),
    [P.userPassword]: (v) => v.length >= 1 && !v.includes(" "),
    [P.staPassword]: (v) => v.length === 0 || v.length >= 8,
    [P.apPassword]: (v) => v.length === 0 || v.length >= 8,
};

/** Arduino's atoi / String::toInt: leading blanks, a sign, digits; else 0. */
function toInt(s) {
    const m = /^\s*([+-]?\d+)/.exec(s);
    return m ? Number(m[1]) : 0;
}

/** isValidIPStringSetting: 4 parts of 1 to 3 digits, each up to 255. The stored form, or undefined. */
function ipValue(s) {
    const parts = s.split(".");
    if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return undefined;
    return parts.map(Number).join(".");
}

/**
 * What the setting stores when written with type T and text raw, like
 * [ESP401] and the commands do (toInt, then a cast to the setting's size),
 * or undefined when its validator refuses it.
 */
function storedValue(s, T, raw) {
    if (!s || s.T !== T) return undefined;
    switch (T) {
        case "B": {
            const v = toInt(raw) & 0xff;
            return BYTE_OK[s.P]?.(v) ? String(v) : undefined;
        }
        case "I": {
            const v = toInt(raw) >>> 0;
            return INT_OK[s.P]?.(v) ? String(v) : undefined;
        }
        case "A":
            return ipValue(raw);
        default:
            if (raw.length > s.S || !/^[\t\r\x20-\x7e\u0080-￿]*$/.test(raw)) return undefined;
            return STRING_OK[s.P]?.(raw) ? raw : undefined;
    }
}

// ------------------------------------------------- parameter parsing

const isSpace = (c) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\v" || c === "\f";

/*
 * The parameters are the text after "]" with the "\n" handle-command.cpp
 * adds. These follow ESP3DCommands::nextWord, get_param, hasTag and
 * get_clean_param: words split at unescaped blanks, a backslash takes the
 * next character as it is (a blank, a backslash).
 */

/** nextWord: the words of the parameters, escapes resolved. */
function words(params) {
    const out = [];
    let i = 0;
    while (i < params.length) {
        while (i < params.length && isSpace(params[i])) i++;
        if (i >= params.length) break;
        let word = "";
        let escaped = false;
        for (; i < params.length; i++) {
            const c = params[i];
            if (escaped) {
                word += c;
                escaped = false;
            } else if (c === "\\") escaped = true;
            else if (isSpace(c)) break;
            else word += c;
        }
        out.push(word);
    }
    return out;
}

/** get_param: the value of the word that starts with label; found even when empty. */
function getParam(params, label) {
    const word = words(params).find((w) => w.startsWith(label));
    return word === undefined ? { value: "", found: false } : { value: word.slice(label.length), found: true };
}

/** hasTag: label as a word, or label=yes/1/true. */
function hasTag(params, label) {
    const v = getParam(params, label + "=").value;
    if (v.length) return ["YES", "1", "TRUE"].includes(v.toUpperCase());
    return words(params).includes(label);
}

/** get_clean_param: the first word, skipping json, json=… and pwd=…. */
function cleanParam(params) {
    return words(params).find((w) => !(w === "json" || w.startsWith("json=") || w.startsWith("pwd="))) ?? "";
}

// ------------------------------------------------------------ answers

/** esp3d_string::jsonEscape */
function jsonEscape(s) {
    let out = "";
    for (const ch of String(s)) {
        const code = ch.charCodeAt(0);
        if (ch === '"' || ch === "\\") out += "\\" + ch;
        else if (code < 0x20) out += "\\u" + code.toString(16).padStart(4, "0");
        else out += ch;
    }
    return out;
}

/**
 * dispatchAnswer: a text is a JSON string, escaped; an object goes as it is.
 * Every answer ends with "\n" (formatCommand).
 */
function answer(id, error, text, isObject = false) {
    const data = isObject ? text : `"${jsonEscape(text)}"`;
    return `{"cmd":"${id}","status":"${error ? "error" : "ok"}","data":${data}}\n`;
}

/** A list answer: head, the items (dispatchIdValue, dispatchSetting, …), tail. */
function list(id, items, close = "]") {
    return `{"cmd":"${id}","status":"ok","data":${close === "]" ? "[" : "{"}${items.join(",")}${close}}\n`;
}

const idValue = (id, value) => `{"id":"${id}","value":"${jsonEscape(value)}"}`;
const keyValue = (key, value) => `"${key}":"${jsonEscape(value)}"`;

/** dispatchSetting: one entry of [ESP400]. */
function settingEntry(s) {
    const value = PASSWORDS.includes(s.P) ? HIDDEN_PASSWORD : s.V;
    let out = `{"F":"${s.F}","P":"${s.P}","T":"${s.T}","V":"${jsonEscape(value)}","H":"${s.H}"`;
    if (s.R) out += ',"R":"1"';
    if (s.O) out += `,"O":[${s.O.map((o) => `{"${Object.keys(o)[0]}":"${Object.values(o)[0]}"}`).join(",")}]`;
    if (s.S !== undefined && !s.O) out += `,"S":"${s.S}"`;
    if (s.M !== undefined) out += `,"M":"${s.M}"`;
    if (s.MS !== undefined) out += `,"MS":"${s.MS}"`;
    return out + "}";
}

// ----------------------------------------------------------- commands

/** The [ESP] help, read from the firmware source so it stays in step. */
function readHelp() {
    const src = fs.readFileSync(path.resolve(__dirname, "../../esp3d/src/core/commands/ESP0.cpp"), "utf8");
    const body = src.slice(src.indexOf("help[] = {"), src.indexOf("};", src.indexOf("help[] = {")));
    const code = body
        .split("\n")
        .filter((l) => !l.trim().startsWith("#"))
        .join("\n")
        .replace(/"\s*\n\s*"/g, ""); // "a" "b" across lines is one string
    return [...code.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
}
const HELP = readHelp();
const helpId = (h) => Number((/^\[ESP(\d*)\]/.exec(h) || [])[1] || 0);

const NETWORKS = [
    { SSID: "Workshop", SIGNAL: "88", IS_PROTECTED: "1" },
    { SSID: "Guest", SIGNAL: "61", IS_PROTECTED: "0" },
    { SSID: 'Neighbour "5G"', SIGNAL: "34", IS_PROTECTED: "1" },
];
/** What DHCP gives the station */
const DHCP = { ip: "192.168.1.57", gw: "192.168.1.1", msk: "255.255.255.0", dns: "192.168.1.1" };

const RANK = { guest: 0, user: 1, admin: 2 };
const ON_OFF = { show: { 1: "ON", 0: "OFF" }, parse: { ON: "1", OFF: "0" } };

/**
 * The commands that show or set one setting, like ESP100.cpp and the others:
 *   read, write: the level to show it, to set it ("user" by default, "admin")
 *   show: stored value -> text (else the value; unknown: "Unknown")
 *   parse: text -> stored value (else the text itself); upper: uppercase first
 *   secret: showing it is an error ("Password not displayable"); noPassword: NOPASSWORD empties it
 *   applied(sim): what the command does besides storing
 */
const SETTING_COMMANDS = {
    100: { P: P.staSsid, write: "admin" },
    101: { P: P.staPassword, read: "admin", write: "admin", secret: true, noPassword: true },
    102: { P: P.ipMode, write: "admin", show: { 1: "DHCP", 0: "STATIC" }, unknown: (v) => "Unknown:" + v, parse: { DHCP: "1", STATIC: "0" } },
    104: { P: P.fallbackMode, write: "admin", show: { 5: "WIFI-SETUP", 0: "OFF" }, parse: { "WIFI-SETUP": "5", OFF: "0" }, upper: true },
    105: { P: P.apSsid, write: "admin" },
    106: { P: P.apPassword, write: "admin", secret: true, noPassword: true },
    107: { P: P.apIp, write: "admin" },
    108: { P: P.apChannel, write: "admin" },
    109: { P: P.fallbackRetry, write: "admin", ...ON_OFF },
    110: {
        P: P.radioMode,
        write: "admin",
        show: { 2: "WIFI-AP", 1: "WIFI-STA", 5: "WIFI-SETUP", 0: "OFF" },
        parse: { "WIFI-AP": "2", "WIFI-STA": "1", "WIFI-SETUP": "5", OFF: "0" },
        upper: true,
        // NetConfig::begin(): the new mode runs at once, the services restart with their settings
        applied: (sim) => sim.network(true),
    },
    112: { P: P.hostname, write: "admin" },
    114: { P: P.radioBoot, write: "admin", ...ON_OFF },
    120: { P: P.httpOn, write: "admin", show: { 0: "OFF" }, unknown: () => "ON", parse: ON_OFF.parse },
    121: { P: P.httpPort, write: "admin" },
    131: { P: P.telnetPort, write: "admin" },
    161: { P: P.websocketPort, write: "admin" },
    550: { P: P.adminPassword, read: "admin", write: "admin", secret: true, applied: (sim) => sim.updateAccounts() },
    555: { P: P.userPassword, write: "user", secret: true, applied: (sim) => sim.updateAccounts() },
    901: { P: P.baud, write: "admin" },
    902: {
        P: P.framing,
        write: "admin",
        show: Object.fromEntries(FRAMINGS.map(([l, v]) => [v, l])),
        parse: Object.fromEntries(FRAMINGS.map(([l, v]) => [l, String(v)])),
        upper: true,
    },
    903: { P: P.pins, write: "admin", show: { ...PIN_NAMES }, parse: Object.fromEntries(PIN_NAMES.map((n, i) => [n, String(i)])), upper: true },
};

/** NetConfig's Wi-Fi mode for a radio mode: "sta", "ap" (setup is an AP) or "" (off). */
function wifiOf(radioMode) {
    return { 1: "sta", 2: "ap", 5: "ap" }[radioMode] || "";
}

class SimBoard {
    /**
     * opts.ports: { http, telnet, websocket }, the defaults of the port settings;
     * opts.bridge(): { owner: null | { kind, ip } }; opts.onRestart() (default:
     * boot() at once); opts.onClose(kind): [ESP130]/[ESP160]CLOSE;
     * opts.onNetwork(): the network and its services restarted or stopped
     * ([ESP110], [ESP115]), see this.running; opts.log(text); opts.webUpdate:
     * the board can take an update over HTTP (default: no)
     */
    constructor(opts = {}) {
        this.ports = { http: 80, telnet: 23, websocket: 8282, ...opts.ports };
        this.bridge = opts.bridge || (() => ({ owner: null }));
        this.onRestart = opts.onRestart || (() => this.boot());
        this.onClose = opts.onClose || (() => {});
        this.onNetwork = opts.onNetwork || (() => {});
        this.log = opts.log || (() => {});
        /** the web app the firmware was built with (ESP_SCREEN): "generic" or "marlin" */
        this.screen = opts.screen || "generic";
        /** ESP3DHal::maxUpdateSize(): 0 when updates are off, as on a board with no room for one */
        this.updateSize = opts.webUpdate ? maxUpdateSize() : 0;
        this.counters = { toUart: 0, fromUart: 0 };
        this.resetSettings();
        this.boot();
    }

    /** ESP3DSettings::reset ([ESP444]RESET, first start): every setting to its default. */
    resetSettings() {
        /** [ESP400]'s settings */
        this.settings = SETTINGS.map((s) => ({ ...s }));
        this.hidden = HIDDEN_SETTINGS.map((s) => ({ ...s }));
        this.setting(P.telnetPort).V = String(this.ports.telnet);
        this.setting(P.websocketPort).V = String(this.ports.websocket);
        this.setting(P.httpPort).V = String(this.ports.http);
    }

    /** The board starts: the running state from the settings. */
    boot() {
        this.network(this.value(P.radioBoot) === "1", false);
        this.uartOn = true;
        this.updateAccounts();
    }

    /** AuthenticationService::update(): the login takes the passwords of the settings. */
    updateAccounts() {
        this.accounts = { admin: this.value(P.adminPassword), user: this.value(P.userPassword) };
    }

    /**
     * NetConfig::begin() (on) or end(): the Wi-Fi mode, and the bridges'
     * ports (0: not running), which only run with the network.
     */
    network(on, notify = true) {
        const wifi = on ? wifiOf(this.value(P.radioMode)) : "";
        const service = (enable, portP) => (wifi && this.value(enable) === "1" ? Number(this.value(portP)) : 0);
        this.running = { wifi, telnet: service(P.telnetOn, P.telnetPort), websocket: service(P.websocketOn, P.websocketPort) };
        if (notify) this.onNetwork();
    }

    /** A setting by position, or by its [ESP400] group and name. */
    setting(f, h) {
        if (h !== undefined) return this.settings.find((s) => s.F === f && s.H === h);
        return [...this.settings, ...this.hidden].find((s) => s.P === f);
    }

    value(f, h) {
        return this.setting(f, h).V;
    }

    /** [ESP800]'s Setup: "Enabled" until setup=1 (the ESP_SETUP byte). */
    get setupDone() {
        return this.value(P.setup) !== "0";
    }

    set setupDone(done) {
        this.setting(P.setup).V = done ? "1" : "0";
    }

    store(s, v) {
        s.V = v;
        this.log(`${s.F || "-"}/${s.H} = ${PASSWORDS.includes(s.P) ? HIDDEN_PASSWORD : v}`);
    }

    status() {
        const value = (p) => this.value(p);
        const owner = this.bridge().owner;
        const label = (p) => Object.keys(this.setting(p).O.find((o) => Object.values(o)[0] === value(p)))[0];
        const uart = this.uartOn ? `${value(P.baud)} ${label(P.framing)}, ${label(P.pins)}` : "OFF";
        const { wifi, telnet, websocket } = this.running;
        const items = [
            ["chip id", "56398"],
            ["CPU Freq", "160Mhz"],
            ["free mem", "38.12 KB"],
            ["FW arch", "ESP8266"],
            ["SDK", "2.2.2-dev(38a443e)"],
            ["Arduino", "3.1.2"],
            ["log", "none"],
            ["flash size", formatBytes(FLASH_SIZE)],
            ["size for update", formatBytes(this.updateSize)],
            ["UART", uart],
            ["UART client", owner ? owner.kind : "none"],
            ["UART bytes", `${this.counters.toUart} sent / ${this.counters.fromUart} received`],
        ];
        if (wifi) items.push(["sleep mode", "none"]);
        items.push(["wifi", wifi ? "ON" : "OFF"], ["hostname", value(P.hostname)], ["MDNS", wifi ? "ON" : "OFF"]);
        // the services run with the network (the simulator's HTTP always does)
        if (wifi) items.push(["HTTP port", String(this.ports.http)]);
        if (telnet) items.push(["Telnet port", String(telnet)]);
        if (owner?.kind === "telnet") items.push(["Telnet Client", owner.ip]);
        if (websocket) items.push(["Websocket port", String(websocket)]);
        if (owner?.kind === "websocket") items.push(["Websocket Client", owner.ip]);
        if (wifi === "sta") {
            const ip = this.ip();
            items.push(
                ["wifi mode", "sta"],
                ["mac", "84:F3:EB:12:34:56"],
                ["SSID", value(P.staSsid)],
                ["signal", "88%"],
                ["phy mode", "11n"],
                ["channel", "6"],
                ["ip mode", value(P.ipMode) === "1" ? "dhcp" : "static"],
                ["ip", ip.ip],
                ["gw", ip.gw],
                ["msk", ip.msk],
                ["DNS", ip.dns],
                ["ap", "OFF"],
                ["mac", "86:F3:EB:12:34:56"]
            );
        } else if (wifi === "ap") {
            items.push(
                ["wifi mode", "ap"],
                ["mac", "86:F3:EB:12:34:56"],
                ["SSID", value(P.apSsid)],
                ["visible", "yes"],
                ["authentication", value(P.apPassword) ? "WPA2" : "none"],
                ["DHCP Server", "ON"],
                ["ip", value(P.apIp)],
                ["gw", value(P.apIp)],
                ["msk", "255.255.255.0"],
                ["clients", "0"],
                ["sta", "OFF"],
                ["mac", "84:F3:EB:12:34:56"]
            );
        }
        items.push(["authentication", "ON"], ["FW ver", VERSION]);
        return items;
    }

    /** The station's address: from DHCP or the static settings. */
    ip() {
        if (this.value(P.ipMode) === "1") return DHCP;
        return { ip: this.value(P.staIp), gw: this.value(P.staGateway), msk: this.value(P.staMask), dns: this.value(P.staDns) };
    }

    /**
     * Answer of the firmware to the cmd parameter of /command at a login
     * level: the text, { code: 401, text } when refused, or null when
     * handle-command.cpp refuses it (not [ESPxxx]: HTTP 400).
     * ctx.logout(): ends the HTTP session ([ESP500]LOGOUT).
     */
    run(cmd, level, ctx = {}) {
        const line = cmd.endsWith("\n") ? cmd : cmd + "\n";
        // ESP3DCommands::is_esp_command
        if (line.length < 5 || !line.startsWith("[ESP") || ![4, 5, 6, 7].some((k) => line[k] === "]")) return null;
        // ESP3DCommands::process: the digits before the first "]"
        const end = line.indexOf("]");
        const id = Number(line.slice(0, end).replace(/\D/g, "") || 0);
        const params = line.slice(end + 1);
        const out = this.execute(id, params, level, ctx);
        return out.denied ? { code: 401, text: out.text } : out.text;
    }

    execute(id, params, level, ctx) {
        const reply = (text, isObject) => ({ text: answer(id, false, text, isObject) });
        const fail = (text, isObject) => ({ text: answer(id, true, text, isObject) });
        const denied = { denied: true, text: answer(id, true, "Wrong authentication level") };
        const can = (need) => RANK[level] >= RANK[need];
        const admin = can("admin");
        const clean = cleanParam(params);
        if (!can("user")) return denied;

        const cmd = SETTING_COMMANDS[id];
        if (cmd) {
            if (!can(cmd.read || "user")) return denied;
            const s = this.setting(cmd.P);
            if (!clean) {
                if (cmd.secret) return fail("Password not displayable");
                if (!cmd.show) return reply(s.V);
                return reply(cmd.show[s.V] ?? (cmd.unknown ? cmd.unknown(s.V) : "Unknown"));
            }
            if (!can(cmd.write)) return denied;
            let raw = cmd.upper ? clean.toUpperCase() : clean;
            if (cmd.parse) raw = cmd.parse[raw] ?? "-1";
            if (cmd.noPassword && hasTag(params, "NOPASSWORD")) raw = "";
            const v = storedValue(s, s.T, raw);
            if (v === undefined) return fail("Invalid parameter");
            this.store(s, v);
            cmd.applied?.(this);
            return reply("ok");
        }

        switch (id) {
            case 0: {
                if (!clean)
                    return {
                        text: list(
                            0,
                            HELP.map((h) => `{"id":"${helpId(h)}","help":"${h}"}`)
                        ),
                    };
                const n = toInt(clean);
                const h = HELP.find((x) => helpId(x) === n);
                if (!h) return fail("This command is not supported: " + n);
                return reply(`{"id":"${n}","help":"${h}"}`, true);
            }
            case 103: {
                const names = { "IP=": P.staIp, "MSK=": P.staMask, "GW=": P.staGateway, "DNS=": P.staDns };
                if (!clean) {
                    const v = (p) => this.value(p);
                    return reply(`{"ip":"${v(P.staIp)}","gw":"${v(P.staGateway)}","msk":"${v(P.staMask)}","dns":"${v(P.staDns)}"}`, true);
                }
                if (!admin) return denied;
                // each given value is written when valid, even if another is not
                let given = false;
                let error = false;
                for (const [label, p] of Object.entries(names)) {
                    const raw = getParam(params, label).value;
                    if (!raw) continue;
                    given = true;
                    const v = storedValue(this.setting(p), "A", raw);
                    if (v === undefined) error = true;
                    else this.store(this.setting(p), v);
                }
                return error || !given ? fail("Invalid parameter") : reply("ok");
            }
            case 111: {
                const wifi = this.running.wifi;
                const ap = this.value(P.apIp);
                const all =
                    wifi === "sta"
                        ? this.ip()
                        : wifi === "ap"
                          ? { ip: ap, gw: ap, msk: "255.255.255.0", dns: ap }
                          : { ip: "0.0.0.0", gw: "0.0.0.0", msk: "0.0.0.0", dns: "0.0.0.0" };
                if (!hasTag(params, "ALL")) return reply(all.ip);
                return reply(`{"ip":"${all.ip}","gw":"${all.gw}","msk":"${all.msk}","dns":"${all.dns}"}`, true);
            }
            case 115: {
                if (!clean) return reply(this.running.wifi ? "ON" : "OFF");
                if (!admin) return denied;
                if (clean === "OFF") {
                    if (this.running.wifi) this.network(false);
                } else if (clean === "ON") {
                    if (!this.running.wifi) this.network(true);
                } else return fail("Invalid parameter");
                return reply("ok");
            }
            case 130:
            case 160: {
                const kind = id === 130 ? "telnet" : "websocket";
                const s = this.setting(id === 130 ? P.telnetOn : P.websocketOn);
                if (!clean) return reply(s.V === "0" ? "OFF" : "ON");
                if (!admin) return denied;
                const on = hasTag(params, "ON");
                const off = hasTag(params, "OFF");
                const close = hasTag(params, "CLOSE");
                if (on || off) this.store(s, off ? "0" : "1");
                if (close) this.onClose(kind);
                return on || off || close ? reply("ok") : fail("Invalid parameter");
            }
            case 400:
                return { text: list(400, this.settings.map(settingEntry)) };
            case 401: {
                if (!admin) return denied;
                const pos = getParam(params, "P=").value;
                const type = getParam(params, "T=").value;
                const val = getParam(params, "V=");
                let error = "";
                if (!pos) error = "Invalid parameter P";
                else if (!type) error = "Invalid parameter T";
                else if (!val.value && !val.found) error = "Invalid parameter V";
                else if (!["B", "S", "A", "I"].includes(type)) error = "Invalid value for T";
                else {
                    const s = this.setting(toInt(pos));
                    const v = storedValue(s, type[0], val.value);
                    if (v === undefined) error = "Invalid value for T";
                    else {
                        this.store(s, v);
                        if (s.P === P.adminPassword || s.P === P.userPassword) this.updateAccounts();
                    }
                }
                if (!error) return reply(pos);
                return fail(`{"error":"${error}"${pos ? `,"position":"${jsonEscape(pos)}"` : ""}}`, true);
            }
            case 410:
                if (clean) return fail("This command doesn't take parameters");
                if (!this.running.wifi) return fail("WiFi not enabled");
                return {
                    text: list(
                        410,
                        NETWORKS.map((n) => `{"SSID":"${jsonEscape(n.SSID)}","SIGNAL":"${n.SIGNAL}","IS_PROTECTED":"${n.IS_PROTECTED}"}`)
                    ),
                };
            case 420:
                return {
                    text: list(
                        420,
                        this.status().map(([k, v]) => idValue(k, v))
                    ),
                };
            case 444: {
                if (!admin) return denied;
                const restart = hasTag(params, "RESTART");
                const reset = hasTag(params, "RESET");
                if (reset) {
                    this.resetSettings();
                    this.updateAccounts();
                    this.log("settings reset");
                }
                if (!restart && !reset) return fail("Invalid parameters");
                const done = [];
                if (reset) done.push("Reset done");
                if (restart) {
                    this.log("restart requested");
                    this.onRestart();
                    done.push("Now restarting...");
                }
                return reply(done.join(", "));
            }
            case 450:
                if (!this.running.wifi) return fail("Network not enabled");
                return { text: list(450, []) };
            case 500: {
                let rest = clean;
                let lvl = level;
                if (rest.toUpperCase() === "LOGOUT") {
                    ctx.logout?.();
                    lvl = "guest";
                    rest = "";
                }
                return rest ? fail("Invalid parameters") : reply(lvl);
            }
            case 510: {
                if (!admin) return denied;
                const s = this.setting(P.sessionTimeout);
                if (!clean) return reply(s.V);
                if (!/^\d{1,3}$/.test(clean) || Number(clean) > 255) return fail("Invalid timeout");
                this.store(s, String(Number(clean)));
                return reply("ok");
            }
            case 800: {
                const setup = getParam(params, "setup=").value;
                if (setup) this.setupDone = setup === "1";
                const info = [
                    keyValue("FWVersion", VERSION),
                    keyValue("Setup", this.setupDone ? "Disabled" : "Enabled"),
                    keyValue("Authentication", "Enabled"),
                    keyValue("TelnetPort", String(this.running.telnet)),
                    keyValue("WebSocketPort", String(this.running.websocket)),
                    keyValue("UARTClient", this.bridge().owner?.kind ?? "none"),
                    keyValue("Hostname", this.value(P.hostname)),
                ];
                if (this.running.wifi) info.push(keyValue("WiFiMode", this.running.wifi === "ap" ? "AP" : "STA"));
                info.push(keyValue("WebUpdate", this.updateSize ? "Enabled" : "Disabled"), keyValue("Screen", this.screen));
                return { text: list(800, info, "}") };
            }
            case 900: {
                if (!clean) return reply(this.uartOn ? "ENABLED" : "DISABLED");
                if (!admin) return denied;
                const enable = hasTag(params, "ENABLE");
                if (!enable && !hasTag(params, "DISABLE")) return fail("Invalid parameters");
                this.uartOn = enable;
                return reply("ok");
            }
            default:
                return fail("Invalid Command");
        }
    }
}

module.exports = { SimBoard, VERSION, HELP, getParam, hasTag, cleanParam };
