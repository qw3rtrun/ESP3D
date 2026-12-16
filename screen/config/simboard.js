const fs = require("fs");
const path = require("path");

/*
 * The firmware's [ESPxxx] commands, as the web app uses them: settings
 * ([ESP400]/[ESP401], same groups and names as core/commands/ESP400.cpp),
 * board info ([ESP800]), status ([ESP420]), Wi-Fi scan ([ESP410]),
 * restart ([ESP444]), help ([ESP]). Used by the simulator (server.js) and by
 * the tests (test/mocks.ts).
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

class SimBoard {
    /**
     * opts.auth: authentication on; opts.ports: { http, telnet, websocket };
     * opts.bridge(): { owner: null | { kind, ip } }; opts.onRestart()
     */
    constructor(opts = {}) {
        this.auth = opts.auth !== false;
        this.ports = { http: 80, telnet: 23, websocket: 8282, ...opts.ports };
        this.bridge = opts.bridge || (() => ({ owner: null }));
        this.onRestart = opts.onRestart || (() => {});
        this.log = opts.log || (() => {});
        this.accounts = { admin: "admin", user: "user" };
        this.counters = { toUart: 0, fromUart: 0 };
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

    /** the bridge is on: its port, else 0 */
    servicePort(group) {
        return this.value(group, "enable") === "1" ? Number(this.value(group, "port")) : 0;
    }

    status() {
        const value = (f, h) => this.value(f, h);
        const setting = (f, h) => this.setting(f, h);
        const owner = this.bridge().owner;
        const telnet = this.servicePort("service/telnetp");
        const ws = this.servicePort("service/websocketp");
        const uart = value("uart/uart", "baud") + " " + optionLabel(setting("uart/uart", "framing")) + ", " + optionLabel(setting("uart/uart", "pins"));
        const items = [
            ["chip id", "56398"],
            ["CPU Freq", "160Mhz"],
            ["free mem", "38.12 KB"],
            ["FW arch", "ESP8266"],
            ["SDK", "2.2.2-dev(38a443e)"],
            ["Arduino", "3.1.2"],
            ["flash size", "1.00 MB"],
            ["size for update", "540.00 KB"],
            ["UART", uart],
            ["UART client", owner ? owner.kind : "none"],
            ["UART bytes", `${this.counters.toUart} sent / ${this.counters.fromUart} received`],
            ["wifi", "ON"],
            ["hostname", value("network/network", "hostname")],
            ["MDNS", "ON"],
            ["HTTP port", value("service/http", "port")],
        ];
        if (telnet) items.push(["Telnet port", String(telnet)]);
        if (owner?.kind === "telnet") items.push(["Telnet Client", owner.ip]);
        if (ws) items.push(["Websocket port", String(ws)]);
        if (owner?.kind === "websocket") items.push(["Websocket Client", owner.ip]);
        items.push(
            ["wifi mode", "sta"],
            ["mac", "84:F3:EB:12:34:56"],
            ["SSID", value("network/sta", "SSID")],
            ["signal", "88%"],
            ["ip mode", value("network/sta", "ip mode") === "1" ? "dhcp" : "static"],
            ["ip", "192.168.1.57"],
            ["gw", "192.168.1.1"],
            ["msk", "255.255.255.0"],
            ["DNS", "192.168.1.1"],
            ["FW ver", VERSION]
        );
        return items;
    }

    /**
     * Answer of the firmware for one command line at a login level: the text,
     * { code: 401, text } when refused, or null if it is not [ESPxxx].
     */
    run(line, level) {
        const value = (f, h) => this.value(f, h);
        const owner = this.bridge().owner;
        const m = /^\[ESP(\d*)\](.*)$/.exec(line.trim());
        if (!m) return null;
        const id = Number(m[1] || 0);
        const args = m[2].trim();
        const json = /(^|\s)json(=(yes|true|1))?(\s|$)/i.test(args);
        const param = args.replace(/(^|\s)json(=\S*)?/gi, "").trim();
        const ok = (data) => JSON.stringify({ cmd: String(id), status: "ok", data });
        const err = (data) => (json ? JSON.stringify({ cmd: String(id), status: "error", data }) : data + "\n");
        const lines = (pairs) => pairs.map(([k, v]) => `${k}: ${v}`).join("\n") + "\n";
        const denied = { code: 401, text: err("Wrong authentication level") };

        switch (id) {
            case 0: {
                if (param) {
                    const h = HELP.find((x) => helpId(x) === Number(param));
                    if (!h) return err("This command is not supported: " + param);
                    return json ? ok({ id: String(Number(param)), help: h }) : h + "\n";
                }
                return json ? ok(HELP.map((h) => ({ id: String(helpId(h)), help: h }))) : "[List of ESP3D commands]\n" + HELP.join("\n") + "\nok\n";
            }
            case 111: {
                const all = { ip: "192.168.1.57", gw: "192.168.1.1", msk: "255.255.255.0", dns: "192.168.1.1" };
                if (!/(^|\s)ALL(\s|$)/.test(param)) return json ? ok(all.ip) : all.ip + "\n";
                return json ? ok(all) : `IP: ${all.ip}\nGW: ${all.gw}\nMSK: ${all.msk}\nDNS: ${all.dns}\n`;
            }
            case 112:
                return json ? ok(value("network/network", "hostname")) : value("network/network", "hostname") + "\n";
            case 400:
                return json
                    ? ok(this.settings.map(settingJson))
                    : "Settings:\n" + this.settings.map((s) => `${s.F}/${s.H}: ${settingJson(s).V}`).join("\n") + "\nok\n";
            case 401: {
                if (level !== "admin") return denied;
                const P = Number(getParam(param, "P=")),
                    T = getParam(param, "T="),
                    V = getParam(param, "V=");
                const s = this.settings.find((x) => x.P === P);
                if (!s || T !== s.T || V === undefined) return err("Invalid parameters");
                if (!validFor(s, V)) return err("Invalid value for T");
                s.V = V;
                if (s.F === "security/security" && isPassword(s)) this.accounts[s.H === "adm pwd" ? "admin" : "user"] = V;
                this.log(`${s.F}/${s.H} = ${isPassword(s) ? "********" : V}`);
                return json ? ok("ok") : "ok\n";
            }
            case 410:
                return json
                    ? ok(NETWORKS)
                    : "Start Scan\n" +
                          NETWORKS.map((n) => `${n.SSID}\t${n.SIGNAL}%\t${n.IS_PROTECTED === "1" ? "Secure" : "Open"}`).join("\n") +
                          "\nEnd Scan\n";
            case 420: {
                const items = this.status();
                return json ? ok(items.map(([id, value]) => ({ id, value }))) : "Configuration:\n" + lines(items) + "ok\n";
            }
            case 444:
                if (level !== "admin") return denied;
                if (!/RESTART/.test(param)) return err("Invalid parameters");
                this.log("restart requested");
                this.onRestart();
                return json ? ok("Restart ongoing") : "Restart ongoing\n";
            case 800: {
                const info = {
                    FWVersion: VERSION,
                    Setup: value("network/network", "radio mode") === "5" ? "Enabled" : "Disabled",
                    Authentication: this.auth ? "Enabled" : "Disabled",
                    TelnetPort: String(this.servicePort("service/telnetp")),
                    WebSocketPort: String(this.servicePort("service/websocketp")),
                    UARTClient: owner ? owner.kind : "none",
                    Hostname: value("network/network", "hostname"),
                    WiFiMode: "STA",
                    WebUpdate: "Enabled",
                };
                return json ? ok(info) : lines(Object.entries(info));
            }
            default:
                if (HELP.some((h) => helpId(h) === id)) return `ESP3D simulator: [ESP${id}] is not simulated\n`;
                return err("Invalid Command");
        }
    }
}

module.exports = { SimBoard, VERSION, HELP };
