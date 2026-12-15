const express = require("express");
const fileUpload = require("express-fileupload");
const chalk = require("chalk");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");
const { Marlin } = require("./marlin");
const { MarlinTcp } = require("./marlin-tcp");

/*
 * ESP3D simulator for development (npm run server / npm run dev), on :8090.
 * The Vite dev server forwards the firmware's URLs here (config/vite.config.mts).
 *
 * It answers like the firmware's HTTP handlers (esp3d/src/modules/http/handlers):
 *   /login     handle-login.cpp     admin/admin and user/user, ESPSESSIONID cookie
 *   /files     handle-files.cpp     list, delete, deletedir, createdir; upload-files.cpp
 *   /updatefw  upload-updatefw.cpp  admin only; "restarts" (forgets the sessions)
 *   /command   handle-command.cpp   logged in only; [ESP], [ESP111], [ESP112],
 *                                   [ESP420], [ESP800] like core/commands/ESPxxx.cpp;
 *                                   other G-code is "forwarded" to the printer
 * and serves the flash files at their path, like the board does.
 *
 * The printer is a Marlin emulator (config/marlin.js), or with
 * --marlin=<host:port> (or ESP3D_MARLIN) a real Marlin on TCP (config/marlin-tcp.js), such
 * as Marlin's own simulator (MarlinSimulator, serial port on TCP 8099). It is
 * behind the data WebSocket on :8282, in plain text like websocket_server.cpp with no
 * subprotocol: one client at a time, a welcome line, [ESP500] pwd=<password>
 * to log in, G-code lines in, the printer's lines out.
 *
 * The flash filesystem is the folder server/flash (created with sample files
 * on first start, ignored by git). Set ESP3D_AUTH=off to simulate a firmware
 * built without AUTHENTICATION_FEATURE (everyone is admin).
 */
const port = Number(process.env.ESP3D_PORT) || 8090;
const STREAM_PORT = Number(process.env.ESP3D_STREAM_PORT) || 8282; // [ESP161], DEFAULT_WEBSOCKET_PORT
const AUTH = process.env.ESP3D_AUTH !== "off";
const FLASH = path.resolve(__dirname, "../server/flash");
const FLASH_SIZE = 1441792; // 1.38 MB: a 1.5 MB LittleFS partition
const ACCOUNTS = { admin: "admin", user: "user" }; // DEFAULT_ADMIN_PWD, DEFAULT_USER_PWD

const log = (tag, color, text) => console.log(color(`[${tag}] ${text}`));

// ------------------------------------------------------------- flash

function seedFlash() {
    if (fs.existsSync(FLASH)) return;
    const files = {
        "index.html.gz": 118420,
        "favicon.ico": 1150,
        "preferences.json": 2310,
        "macros/home_all.gco": 64,
        "macros/level_bed.gco": 212,
        "www/logo.png": 9870,
    };
    for (const [name, size] of Object.entries(files)) {
        const file = path.join(FLASH, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Buffer.alloc(size, 32));
    }
    log("flash", chalk.yellow, `created ${FLASH} with sample files`);
}

/** Flash path ("/www/a.txt") to a disk path inside FLASH, or null if it escapes. */
function onDisk(p) {
    const full = path.resolve(FLASH, "." + path.posix.normalize("/" + p));
    return full === FLASH || full.startsWith(FLASH + path.sep) ? full : null;
}

function usedBytes(dir = FLASH) {
    let sum = 0;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        sum += e.isDirectory() ? usedBytes(p) : fs.statSync(p).size;
    }
    return sum;
}

/** esp3d_string::formatBytes */
function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** The JSON every /files request answers with. */
function listing(p, status = "ok") {
    const dir = onDisk(p);
    const files = [];
    if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            files.push({ name: e.name, size: e.isDirectory() ? "-1" : formatBytes(fs.statSync(path.join(dir, e.name)).size) });
        }
    } else {
        status = status === "ok" ? `${p} does not exists!` : `${status}, ${p} does not exists!`;
    }
    const used = usedBytes();
    return { files, path: p, occupation: String(Math.round((100 * used) / FLASH_SIZE)), status, total: formatBytes(FLASH_SIZE), used: formatBytes(used) };
}

/** "path" argument, cleaned like handle-files.cpp: trimmed, no "//", trailing "/". */
function cleanPath(p) {
    p = String(p || "/").trim().replace(/\/\/+/g, "/");
    return p.endsWith("/") ? p : p + "/";
}

// ----------------------------------------------------------- commands

const BOARD = { ip: "192.168.1.57", gw: "192.168.1.1", msk: "255.255.255.0", dns: "192.168.1.1", hostname: "esp3d", version: "3.0.0" };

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

/** Answer of the firmware for one command line (esp3d_commands.cpp). */
function runCommand(line) {
    const m = /^\[ESP(\d*)\](.*)$/.exec(line.trim());
    if (!m) {
        if (line.trim()) marlin.process(line);
        return "ESP3D says: command forwarded";
    }
    const id = Number(m[1] || 0);
    const args = m[2].trim();
    const json = /(^|\s)json(=(yes|true|1))?(\s|$)/i.test(args);
    const param = args.replace(/(^|\s)json(=\S*)?/gi, "").trim();
    const ok = (data) => JSON.stringify({ cmd: String(id), status: "ok", data });
    const lines = (pairs) => pairs.map(([k, v]) => `${k}: ${v}`).join("\n") + "\n";

    switch (id) {
        case 0: {
            if (param) {
                const h = HELP.find((x) => helpId(x) === Number(param));
                if (!h) return json ? JSON.stringify({ cmd: "0", status: "error", data: "This command is not supported: " + param }) : `This command is not supported: ${param}\n`;
                return json ? ok({ id: String(Number(param)), help: h }) : h + "\n";
            }
            return json ? ok(HELP.map((h) => ({ id: String(helpId(h)), help: h }))) : "[List of ESP3D commands]\n" + HELP.join("\n") + "\nok\n";
        }
        case 111: {
            if (!/(^|\s)ALL(\s|$)/.test(param)) return json ? ok(BOARD.ip) : BOARD.ip + "\n";
            const all = { ip: BOARD.ip, gw: BOARD.gw, msk: BOARD.msk, dns: BOARD.dns };
            return json ? ok(all) : `IP: ${all.ip}\nGW: ${all.gw}\nMSK: ${all.msk}\nDNS: ${all.dns}\n`;
        }
        case 161:
            return json ? ok(String(STREAM_PORT)) : STREAM_PORT + "\n";
        case 112:
            return json ? ok(BOARD.hostname) : BOARD.hostname + "\n";
        case 420: {
            const used = usedBytes();
            const info = [
                ["chip id", "56398"],
                ["CPU Freq", "240Mhz"],
                ["CPU Temp", "58.3C"],
                ["free mem", "212.36 KB"],
                ["FW arch", "ESP32-3-2"],
                ["SDK", "v4.4.7"],
                ["flash size", "4.00 MB"],
                ["size for update", "1.87 MB"],
                ["FS type", "LittleFS"],
                ["FS usage", `${formatBytes(used)}/${formatBytes(FLASH_SIZE)}`],
                ["hostname", BOARD.hostname],
                ["HTTP port", "80"],
                ["Websocket port", "80"],
                ["wifi", "ON"],
                ["wifi mode", "sta"],
                ["SSID", "Workshop"],
                ["signal", "88%"],
                ["ip mode", "dhcp"],
                ["ip", BOARD.ip],
                ["gw", BOARD.gw],
                ["msk", BOARD.msk],
                ["DNS", BOARD.dns],
                ["authentication", AUTH ? "ON" : "OFF"],
                ["targetfw", "marlin"],
                ["FW ver", BOARD.version],
            ];
            return json ? ok(info.map(([id, value]) => ({ id, value }))) : "Configuration:\n" + lines(info) + "ok\n";
        }
        case 800: {
            const info = {
                FWVersion: BOARD.version,
                FWTarget: "marlin",
                FWTargetID: "20",
                Setup: "Enabled",
                SDConnection: "none",
                SerialProtocol: "Raw",
                Authentication: AUTH ? "Enabled" : "Disabled",
                WebCommunication: "Synchronous",
                WebSocketIP: BOARD.ip,
                WebSocketPort: "81",
                Hostname: BOARD.hostname,
                WiFiMode: "STA",
                WebUpdate: "Enabled",
                FlashFileSystem: "LittleFS",
                HostPath: "/",
                Time: "none",
            };
            return json ? ok(info) : lines(Object.entries(info));
        }
        default:
            if (HELP.some((h) => helpId(h) === id)) return `ESP3D simulator: [ESP${id}] is not simulated\n`;
            return json ? JSON.stringify({ cmd: `[ESP${id}]`, status: "error", data: "Invalid Command" }) : `Invalid Command: [ESP${id}]\n`;
    }
}

// ----------------------------------------------------------- sessions

const sessions = new Map(); // ESPSESSIONID -> "admin" | "user"

function sessionId(req) {
    const m = /(?:^|;\s*)ESPSESSIONID=([^;]*)/.exec(req.headers.cookie || "");
    return m ? m[1] : "";
}

/** AuthenticationService::getAuthenticatedLevel */
function levelOf(req) {
    if (!AUTH) return "admin";
    return sessions.get(sessionId(req)) || "guest";
}

function refuse(res) {
    res.status(401).type("text/plain").send("Wrong authentication!");
}

// ---------------------------------------------------------------- app

const app = express();
app.use(fileUpload({ preserveExtension: true, preservePath: true })); // keep "/www/a.txt": the firmware names files by path
app.use((req, res, next) => {
    res.set("Cache-Control", "no-cache");
    next();
});

app.get("/login", (req, res) => {
    const q = req.query;
    if (!AUTH) return res.json({ status: "ok", authentication_lvl: "admin" });
    if (q.DISCONNECT === "YES") {
        sessions.delete(sessionId(req));
        log("login", chalk.magenta, "disconnected");
        res.set("Set-Cookie", "ESPSESSIONID=0");
        return res.status(401).json({ status: "disconnected", authentication_lvl: "guest" });
    }
    const level = levelOf(req); // the answer reports the level from before a login
    let code = 401;
    let status = "Wrong authentication!";
    if (q.SUBMIT !== undefined) {
        const user = String(q.USER || "");
        if (ACCOUNTS[user] !== undefined && ACCOUNTS[user] === String(q.PASSWORD)) {
            code = 200;
            status = "ok";
            if (level !== user) {
                const id = crypto.randomBytes(8).toString("hex");
                sessions.delete(sessionId(req));
                sessions.set(id, user);
                res.set("Set-Cookie", `ESPSESSIONID=${id}`);
            }
            log("login", chalk.magenta, `logged in as ${user}`);
        } else {
            log("login", chalk.red, `wrong password for "${user}"`);
        }
    } else if (level !== "guest") {
        code = 200;
        status = "Identified";
    }
    res.status(code).json({ status, authentication_lvl: level });
});

app.get("/files", (req, res) => {
    if (levelOf(req) === "guest") return refuse(res);
    const p = cleanPath(req.query.path);
    const name = String(req.query.filename || "");
    const target = onDisk(p + name);
    let status = "ok";
    const exists = target && fs.existsSync(target);
    switch (req.query.action) {
        case "delete":
            if (!exists || fs.statSync(target).isDirectory()) status = `${name} does not exists!`;
            else (fs.rmSync(target), (status = `${name} deleted`));
            break;
        case "deletedir":
            if (!exists || !fs.statSync(target).isDirectory()) status = `Cannot deleted ${name}`;
            else (fs.rmSync(target, { recursive: true }), (status = `${name} deleted`));
            break;
        case "createdir":
            if (!target) status = `Cannot create ${name}`;
            else if (exists) status = `${name} already exists!`;
            else (fs.mkdirSync(target), (status = `${name} created`));
            break;
    }
    if (req.query.action && req.query.action !== "list") log("files", chalk.blue, `${req.query.action} ${p}${name}: ${status}`);
    res.json(listing(p, status));
});

/** The uploaded files: req.files.myfiles is one file or an array. */
function uploaded(req) {
    const f = req.files && req.files.myfiles;
    return f ? (Array.isArray(f) ? f : [f]) : [];
}

app.post("/files", (req, res) => {
    if (levelOf(req) === "guest") return refuse(res);
    const p = cleanPath(req.body.path);
    let status = "ok";
    const files = uploaded(req);
    const incoming = files.reduce((s, f) => s + f.size, 0);
    if (usedBytes() + incoming > FLASH_SIZE) status = "Upload failed";
    for (const f of status === "ok" ? files : []) {
        // The form names each file by its full flash path, its size by that path + "S".
        const expected = Number(req.body[f.name + "S"]);
        const target = onDisk(f.name);
        if (!target || (expected && expected !== f.size)) {
            status = "Upload failed";
            continue;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, f.data);
    }
    log("files", chalk.blue, `upload ${files.map((f) => f.name).join(", ")}: ${status}`);
    res.json(listing(p, status));
});

app.post("/updatefw", (req, res) => {
    if (levelOf(req) !== "admin") return refuse(res);
    const [fw] = uploaded(req);
    let status = "no file";
    if (fw) {
        const expected = Number(req.body[fw.name + "S"]);
        status = fw.size > 0 && (!expected || expected === fw.size) ? "ok" : "error";
    }
    log("update", status === "ok" ? chalk.green : chalk.red, `${fw ? `${fw.name} (${formatBytes(fw.size)})` : "no file"}: ${status}`);
    res.json({ status });
    if (status === "ok") {
        // The real board restarts and forgets every session.
        sessions.clear();
        log("update", chalk.green, "restarted: sessions cleared");
    }
});

app.get("/command", (req, res) => {
    if (levelOf(req) === "guest") return refuse(res);
    const cmd = String(req.query.cmd || req.query.commandText || "");
    const answer = runCommand(cmd);
    log("command", chalk.white, `${cmd} -> ${answer.split("\n")[0]}`);
    res.type("text/plain").send(answer);
});

// The board serves its flash files at their path.
app.use(express.static(FLASH, { index: false }));

// ------------------------------------------------- printer and data socket

// The printer: a real Marlin on TCP (--marlin=host:port, or ESP3D_MARLIN), else the emulator.
const MARLIN_TCP = (process.argv.find((a) => a.startsWith("--marlin=")) || "").slice("--marlin=".length) || process.env.ESP3D_MARLIN;
const marlin = MARLIN_TCP ? new MarlinTcp(MARLIN_TCP, (msg) => log("marlin", chalk.cyan, msg)) : new Marlin();
let streamClient = null; // { ws, level }

/** Answers to the socket's client; only it ever talks on the socket. */
const reply = (ws, text) => ws.readyState === ws.OPEN && ws.send(text + "\n");

// The printer's lines go to the authenticated client (all_clients in the firmware).
marlin.on("line", (line) => {
    if (streamClient && streamClient.level !== "guest") reply(streamClient.ws, line);
});

const stream = new WebSocketServer({
    port: STREAM_PORT,
    // No subprotocol: plain text. Offered ones are refused, as this simulator only speaks text.
    handleProtocols: () => false,
});

stream.on("connection", (ws) => {
    if (streamClient) {
        reply(ws, "error: another client is already connected");
        log("stream", chalk.red, "refused: another client is connected");
        return ws.close();
    }
    const client = { ws, level: AUTH ? "guest" : "admin" };
    streamClient = client;
    log("stream", chalk.green, "client connected");
    reply(ws, AUTH ? `Welcome to ESP3D V${BOARD.version}, please enter a command with credentials.` : `Welcome to ESP3D V${BOARD.version}.`);

    let rx = "";
    ws.on("message", (data, binary) => {
        if (binary) return; // file transfer is not simulated
        rx += data.toString();
        const lines = rx.split("\n");
        rx = lines.pop();
        for (const raw of lines) {
            const line = raw.replace(/\r$/, "").trim();
            if (!line) continue;
            const m = /^\[ESP(\d*)\](.*)$/.exec(line);
            const pwd = m ? (/(?:^|\s)pwd=(\S*)/.exec(m[2]) || [])[1] : undefined;
            if (pwd !== undefined && AUTH) {
                const user = Object.keys(ACCOUNTS).find((u) => ACCOUNTS[u] === pwd);
                if (!user) {
                    reply(ws, "Wrong password");
                    log("stream", chalk.red, "wrong password");
                    continue;
                }
                client.level = user;
                log("stream", chalk.green, `logged in as ${user}`);
            }
            if (m && Number(m[1]) === 500) {
                if (/LOGOUT/i.test(m[2])) client.level = AUTH ? "guest" : "admin";
                reply(ws, client.level);
                continue;
            }
            if (client.level === "guest") {
                reply(ws, "error: authentication required, use [ESP500] pwd=<password>");
                continue;
            }
            if (m) {
                reply(ws, runCommand(line).replace(/\n$/, ""));
                continue;
            }
            log("stream", chalk.white, line);
            marlin.process(line);
        }
    });
    ws.on("close", () => {
        if (streamClient === client) streamClient = null;
        log("stream", chalk.yellow, "client disconnected");
    });
});

seedFlash();
app.listen(port, () =>
    log(
        "express",
        chalk.green,
        `ESP3D simulator on port ${port}, printer socket on ${STREAM_PORT} (${MARLIN_TCP ? "Marlin at " + MARLIN_TCP : "Marlin emulator"}), authentication ${AUTH ? "on (admin/admin, user/user)" : "off"}`
    )
);
