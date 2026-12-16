const fs = require("fs");
const path = require("path");

/*
 * The firmware's [ESPxxx] commands (docs/Commands.md), answered like
 * core/commands/ESPxxx.cpp: same access levels, same plain and JSON answers,
 * same settings ([ESP400]'s groups and names). Used by the simulator
 * (server.js) and by the tests (test/mocks.ts).
 */
const VERSION = "3.0.0-minimal";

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
const optionLabel = (s) => Object.keys((s.O || []).find((o) => Object.values(o)[0] === s.V) || { [s.V]: 0 })[0];
const isPassword = (s) => s.H.endsWith("pwd");

/** The answer line of one setting in [ESP400] json (dispatchSetting). */
function settingJson(s) {
    const out = { F: s.F, P: String(s.P), T: s.T, V: isPassword(s) ? "********" : s.V, H: s.H };
    if (s.R) out.R = "1";
    if (s.O) out.O = s.O;
    if (s.S !== undefined && !s.O) out.S = String(s.S);
    if (s.M !== undefined) out.M = String(s.M);
    if (s.MS !== undefined) out.MS = String(s.MS);
    return out;
}

/** ESP3DSettings::isValid* for [ESP401]. */
function validFor(s, v) {
    if (s.O) return s.O.some((o) => Object.values(o)[0] === v);
    if (s.T === "A") return /^\d{1,3}(\.\d{1,3}){3}$/.test(v);
    if (s.T === "B" || s.T === "I") return /^\d+$/.test(v) && Number(v) >= (s.M ?? 0) && Number(v) <= (s.S ?? Infinity);
    return v.length <= s.S && (v.length >= s.M || v.length === s.MS);
}

/** get_param: the value after "label", up to an unescaped space. */
function getParam(args, label) {
    const i = (" " + args).indexOf(" " + label);
    if (i < 0) return undefined;
    let v = "";
    for (let k = i + label.length; k < args.length; k++) {
        const c = args[k];
        if (c === "\\" && k + 1 < args.length) v += args[++k];
        else if (c === " ") break;
        else v += c;
    }
    return v;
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

const ON_OFF = { ON: "1", OFF: "0" };

/**
 * Commands that show or set one setting: [group, name, labels, options].
 * labels: what the command takes and shows, to the stored value (else the
 * value itself). options.password: never shown, NOPASSWORD for empty;
 * options.access: "admin" to read too, "user" to set; options.close: CLOSE
 * disconnects the bridge's client.
 */
const SETTING_COMMANDS = {
    100: ["network/sta", "SSID"],
    101: ["network/sta", "pwd", null, { password: true }],
    102: ["network/sta", "ip mode", { DHCP: "1", STATIC: "0" }],
    104: ["network/sta", "sta fallback mode", { "WIFI-SETUP": "5", OFF: "0" }],
    105: ["network/ap", "SSID"],
    106: ["network/ap", "pwd", null, { password: true }],
    107: ["network/ap", "ip"],
    108: ["network/ap", "channel"],
    109: ["network/sta", "sta fallback retry", ON_OFF],
    110: ["network/network", "radio mode", { "WIFI-STA": "1", "WIFI-AP": "2", "WIFI-SETUP": "5", OFF: "0" }],
    112: ["network/network", "hostname"],
    114: ["network/network", "radio_boot", ON_OFF],
    120: ["service/http", "enable", ON_OFF],
    121: ["service/http", "port"],
    130: ["service/telnetp", "enable", ON_OFF, { close: "telnet" }],
    131: ["service/telnetp", "port"],
    160: ["service/websocketp", "enable", ON_OFF, { close: "websocket" }],
    161: ["service/websocketp", "port"],
    510: ["security/security", "session timeout", null, { access: "admin" }],
    550: ["security/security", "adm pwd", null, { password: true, access: "admin" }],
    555: ["security/security", "user pwd", null, { password: true, access: "user" }],
    901: ["uart/uart", "baud"],
    902: ["uart/uart", "framing", Object.fromEntries(FRAMINGS.map(([l, v]) => [l, String(v)]))],
    903: ["uart/uart", "pins", { DEFAULT: "0", SWAPPED: "1", TX2: "2" }],
};

const STA_IP = { IP: "ip", GW: "gw", MSK: "msk", DNS: "DNS" };

class SimBoard {
    /**
     * opts.auth: authentication on; opts.ports: { http, telnet, websocket };
     * opts.bridge(): { owner: null | { kind, ip } }; opts.onRestart();
     * opts.onClose(kind): [ESP130]/[ESP160]CLOSE; opts.log(text)
     */
    constructor(opts = {}) {
        this.auth = opts.auth !== false;
        this.ports = { http: 80, telnet: 23, websocket: 8282, ...opts.ports };
        this.bridge = opts.bridge || (() => ({ owner: null }));
        this.onRestart = opts.onRestart || (() => {});
        this.onClose = opts.onClose || (() => {});
        this.log = opts.log || (() => {});
        this.reset();
    }

    /** Every setting back to its default ([ESP444]RESET, first start). */
    reset() {
        this.accounts = { admin: "admin", user: "user" };
        this.counters = { toUart: 0, fromUart: 0 };
        /** ESP_SETUP: [ESP800] says "Setup: Enabled" until setup=1 */
        this.setupDone = false;
        this.uartOn = true;
        this.settings = SETTINGS.map((s) => ({ ...s }));
        for (const s of this.settings) {
            if (s.F === "service/telnetp" && s.H === "port") s.V = String(this.ports.telnet);
            if (s.F === "service/websocketp" && s.H === "port") s.V = String(this.ports.websocket);
            if (s.F === "service/http" && s.H === "port") s.V = String(this.ports.http);
        }
    }

    setting(f, h) {
        return this.settings.find((s) => s.F === f && s.H === h);
    }

    value(f, h) {
        return this.setting(f, h).V;
    }

    /** Stores a value; keeps the login passwords in step. */
    store(s, v) {
        s.V = v;
        if (s.F === "security/security" && isPassword(s)) this.accounts[s.H === "adm pwd" ? "admin" : "user"] = v;
        this.log(`${s.F}/${s.H} = ${isPassword(s) ? "********" : v}`);
    }

    /** the bridge is on: its port, else 0 */
    servicePort(group) {
        return this.value(group, "enable") === "1" ? Number(this.value(group, "port")) : 0;
    }

    /** "sta", "ap" or "" (Wi-Fi off) */
    wifiMode() {
        if (this.value("network/network", "radio_boot") !== "1") return "";
        return { 1: "sta", 2: "ap", 5: "ap" }[this.value("network/network", "radio mode")] || "";
    }

    status() {
        const value = (f, h) => this.value(f, h);
        const setting = (f, h) => this.setting(f, h);
        const owner = this.bridge().owner;
        const telnet = this.servicePort("service/telnetp");
        const ws = this.servicePort("service/websocketp");
        const uart = this.uartOn
            ? value("uart/uart", "baud") + " " + optionLabel(setting("uart/uart", "framing")) + ", " + optionLabel(setting("uart/uart", "pins"))
            : "OFF";
        const mode = this.wifiMode();
        const items = [
            ["chip id", "56398"],
            ["CPU Freq", "160Mhz"],
            ["free mem", "38.12 KB"],
            ["FW arch", "ESP8266"],
            ["SDK", "2.2.2-dev(38a443e)"],
            ["Arduino", "3.1.2"],
            ["flash size", "1.00 MB"],
            ["size for update", "536.00 KB"],
            ["UART", uart],
            ["UART client", owner ? owner.kind : "none"],
            ["UART bytes", `${this.counters.toUart} sent / ${this.counters.fromUart} received`],
        ];
        if (mode) items.push(["sleep mode", "none"]);
        items.push(["wifi", mode ? "ON" : "OFF"], ["hostname", value("network/network", "hostname")], ["MDNS", mode ? "ON" : "OFF"]);
        if (value("service/http", "enable") === "1") items.push(["HTTP port", value("service/http", "port")]);
        if (telnet) items.push(["Telnet port", String(telnet)]);
        if (owner?.kind === "telnet") items.push(["Telnet Client", owner.ip]);
        if (ws) items.push(["Websocket port", String(ws)]);
        if (owner?.kind === "websocket") items.push(["Websocket Client", owner.ip]);
        if (mode === "sta") {
            const dhcp = value("network/sta", "ip mode") === "1";
            items.push(
                ["wifi mode", "sta"],
                ["mac", "84:F3:EB:12:34:56"],
                ["SSID", value("network/sta", "SSID")],
                ["signal", "88%"],
                ["phy mode", "11n"],
                ["channel", "6"],
                ["ip mode", dhcp ? "dhcp" : "static"],
                ["ip", dhcp ? "192.168.1.57" : value("network/sta", "ip")],
                ["gw", dhcp ? "192.168.1.1" : value("network/sta", "gw")],
                ["msk", dhcp ? "255.255.255.0" : value("network/sta", "msk")],
                ["DNS", dhcp ? "192.168.1.1" : value("network/sta", "DNS")]
            );
        } else if (mode === "ap") {
            items.push(
                ["wifi mode", "ap"],
                ["mac", "86:F3:EB:12:34:56"],
                ["SSID", value("network/ap", "SSID")],
                ["visible", "yes"],
                ["authentication", value("network/ap", "pwd") ? "WPA2" : "none"],
                ["DHCP Server", "ON"],
                ["ip", value("network/ap", "ip")],
                ["gw", value("network/ap", "ip")],
                ["msk", "255.255.255.0"],
                ["clients", "0"]
            );
        }
        items.push(["FW ver", VERSION]);
        return items;
    }

    /**
     * Answer of the firmware for one command line at a login level: the text,
     * { code: 401, text } when refused, or null if it is not [ESPxxx].
     * ctx.logout(): ends the HTTP session ([ESP500]LOGOUT).
     */
    run(line, level, ctx = {}) {
        const value = (f, h) => this.value(f, h);
        const owner = this.bridge().owner;
        const m = /^\[ESP(\d*)\](.*)$/.exec(line.trim());
        if (!m) return null;
        const id = Number(m[1] || 0);
        const args = m[2].trim();
        const json = /(^|\s)json(=(yes|true|1))?(\s|$)/i.test(args);
        const param = args.replace(/(^|\s)json(=\S*)?/gi, "").trim();
        // get_clean_param: the parameter without tags, escapes resolved
        const clean = param.replace(/\\(.)/g, "$1");
        const ok = (data) => JSON.stringify({ cmd: String(id), status: "ok", data });
        const err = (data) => (json ? JSON.stringify({ cmd: String(id), status: "error", data }) : data + "\n");
        // dispatchAnswer: a plain answer, or {"data":"..."} (an object as it is)
        const answer = (data) => (json ? ok(data) : (typeof data === "string" ? data : JSON.stringify(data)) + "\n");
        const lines = (pairs) => pairs.map(([k, v]) => `${k}: ${v}`).join("\n") + "\n";
        const denied = { code: 401, text: err("Wrong authentication level") };
        const admin = level === "admin";

        if (SETTING_COMMANDS[id]) {
            const [group, name, labels, opt = {}] = SETTING_COMMANDS[id];
            const s = this.setting(group, name);
            if (opt.access === "admin" && !admin) return denied;
            if (!clean) {
                if (opt.password) return err(id === 101 || id === 106 ? "Password not displayable" : "Invalid parameters");
                const label = labels && Object.keys(labels).find((k) => labels[k] === s.V);
                return answer(labels ? label || "Unknown" : s.V);
            }
            if (!admin && opt.access !== "user") return denied;
            if (opt.close && clean.toUpperCase() === "CLOSE") {
                this.onClose(opt.close);
                return answer("ok");
            }
            let v = clean;
            if (labels) v = labels[clean.toUpperCase()] ?? labels[clean];
            if (opt.password && clean === "NOPASSWORD") v = "";
            if (v === undefined || !validFor(s, v)) return err("Invalid parameter");
            this.store(s, v);
            return answer("ok");
        }

        switch (id) {
            case 0: {
                if (param) {
                    const h = HELP.find((x) => helpId(x) === Number(param));
                    if (!h) return err("This command is not supported: " + param);
                    return json ? ok({ id: String(Number(param)), help: h }) : h + "\n";
                }
                return json ? ok(HELP.map((h) => ({ id: String(helpId(h)), help: h }))) : "[List of ESP3D commands]\n" + HELP.join("\n") + "\nok\n";
            }
            case 103: {
                if (!clean) {
                    const ip = Object.fromEntries(Object.entries(STA_IP).map(([k, n]) => [k.toLowerCase(), value("network/sta", n)]));
                    return answer(json ? ip : `IP: ${ip.ip}, GW: ${ip.gw}, MSK: ${ip.msk}, DNS: ${ip.dns}`);
                }
                if (!admin) return denied;
                const given = Object.keys(STA_IP).filter((k) => getParam(param, k + "=") !== undefined);
                if (!given.length || given.some((k) => !validFor(this.setting("network/sta", STA_IP[k]), getParam(param, k + "="))))
                    return err("Invalid parameter");
                for (const k of given) this.store(this.setting("network/sta", STA_IP[k]), getParam(param, k + "="));
                return answer("ok");
            }
            case 111: {
                const sta = this.wifiMode() === "sta";
                const dhcp = value("network/sta", "ip mode") === "1";
                const all = sta
                    ? dhcp
                        ? { ip: "192.168.1.57", gw: "192.168.1.1", msk: "255.255.255.0", dns: "192.168.1.1" }
                        : { ip: value("network/sta", "ip"), gw: value("network/sta", "gw"), msk: value("network/sta", "msk"), dns: value("network/sta", "DNS") }
                    : { ip: value("network/ap", "ip"), gw: value("network/ap", "ip"), msk: "255.255.255.0", dns: value("network/ap", "ip") };
                if (!/(^|\s)ALL(\s|$)/.test(param)) return answer(all.ip);
                return json ? ok(all) : `IP: ${all.ip}\nGW: ${all.gw}\nMSK: ${all.msk}\nDNS: ${all.dns}\n`;
            }
            case 115:
                if (!clean) return answer(this.wifiMode() ? "ON" : "OFF");
                if (!admin) return denied;
                if (!["ON", "OFF"].includes(clean.toUpperCase())) return err("Invalid parameter");
                return answer("ok");
            case 400:
                return json
                    ? ok(this.settings.map(settingJson))
                    : "Settings:\n" + this.settings.map((s) => `${s.F}/${s.H}: ${settingJson(s).V}`).join("\n") + "\nok\n";
            case 401: {
                if (!admin) return denied;
                const P = Number(getParam(param, "P=")),
                    T = getParam(param, "T="),
                    V = getParam(param, "V=");
                const s = this.settings.find((x) => x.P === P);
                if (!s || T !== s.T || V === undefined) return err("Invalid parameters");
                if (!validFor(s, V)) return err("Invalid value for T");
                this.store(s, V);
                return answer("ok");
            }
            case 410:
                if (!this.wifiMode()) return err("WiFi not enabled");
                return json
                    ? ok(NETWORKS)
                    : "Start Scan\n" +
                          NETWORKS.map((n) => `${n.SSID}\t${n.SIGNAL}%\t${n.IS_PROTECTED === "1" ? "Secure" : "Open"}`).join("\n") +
                          "\nEnd Scan\n";
            case 420: {
                const items = this.status();
                return json ? ok(items.map(([id, value]) => ({ id, value }))) : "Configuration:\n" + lines(items) + "ok\n";
            }
            case 444: {
                if (!admin) return denied;
                const has = (tag) => new RegExp(`(^|\\s)${tag}(\\s|$)`).test(param);
                if (!has("RESTART") && !has("RESET")) return err("Invalid parameters");
                const done = [];
                if (has("RESET")) {
                    this.reset();
                    this.log("settings reset");
                    done.push("Reset done");
                }
                if (has("RESTART")) {
                    this.log("restart requested");
                    this.onRestart();
                    done.push("Now restarting...");
                }
                return answer(done.join(", "));
            }
            case 450:
                if (!this.wifiMode()) return err("Network not enabled");
                return json ? ok([]) : "Start Scan\nEnd Scan\n";
            case 500:
                if (clean && clean.toUpperCase() !== "LOGOUT") return err("Invalid parameters");
                if (clean) {
                    ctx.logout?.();
                    return answer("guest");
                }
                return answer(level);
            case 800: {
                const setup = getParam(param, "setup=");
                if (setup !== undefined) this.setupDone = setup === "1";
                const info = {
                    FWVersion: VERSION,
                    Setup: this.setupDone ? "Disabled" : "Enabled",
                    Authentication: this.auth ? "Enabled" : "Disabled",
                    TelnetPort: String(this.servicePort("service/telnetp")),
                    WebSocketPort: String(this.servicePort("service/websocketp")),
                    UARTClient: owner ? owner.kind : "none",
                    Hostname: value("network/network", "hostname"),
                };
                const mode = this.wifiMode();
                if (mode) info.WiFiMode = mode.toUpperCase();
                info.WebUpdate = "Enabled";
                return json ? ok(info) : lines(Object.entries(info));
            }
            case 900:
                if (!clean) return answer(this.uartOn ? "ENABLED" : "DISABLED");
                if (!admin) return denied;
                if (!["ENABLE", "DISABLE"].includes(clean.toUpperCase())) return err("Invalid parameters");
                this.uartOn = clean.toUpperCase() === "ENABLE";
                return answer("ok");
            default:
                return json ? JSON.stringify({ cmd: `[ESP${id}]`, status: "error", data: "Invalid Command" }) : `Invalid Command: [ESP${id}]\n`;
        }
    }
}

module.exports = { SimBoard, VERSION, HELP };
