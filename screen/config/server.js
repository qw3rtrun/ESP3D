const express = require("express");
const fileUpload = require("express-fileupload");
const chalk = require("chalk");
const crypto = require("crypto");
const net = require("net");
const { WebSocketServer } = require("ws");
const { SimBoard, VERSION } = require("./simboard");

/*
 * Bridge simulator for development (npm run server / npm run dev), on :8090.
 * The Vite dev server forwards the firmware's URLs here (config/vite.config.mts).
 *
 * It answers like the firmware's HTTP handlers (esp3d/src/modules/http/handlers):
 *   /login     handle-login.cpp     admin/admin and user/user, ESPSESSIONID cookie
 *   /updatefw  upload-updatefw.cpp  admin only; "restarts" (forgets the sessions)
 *   /command   handle-command.cpp   [ESPxxx] only (anything else: 400); every
 *                                   command of docs/Commands.md (simboard.js)
 *
 * The bridges, one client at a time across both, like modules/bridge:
 *   WebSocket on :8282 ([ESP161]): text or binary in, UART bytes out as binary
 *   telnet (raw TCP) on :2323 ([ESP131], 23 on the board)
 * The UART behind them echoes each line back ("echo: <line>"), or with
 * --uart=<host:port> (or ESP3D_UART) is a TCP connection to that address,
 * e.g. a serial-to-TCP tool or a firmware simulator.
 *
 * Set ESP3D_AUTH=off to simulate a firmware built without authentication.
 */
const port = Number(process.env.ESP3D_PORT) || 8090;
const AUTH = process.env.ESP3D_AUTH !== "off";

const log = (tag, color, text) => console.log(color(`[${tag}] ${text}`));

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

const WS_PORT = Number(process.env.ESP3D_WS_PORT) || 8282;
const TELNET_PORT = Number(process.env.ESP3D_TELNET_PORT) || 2323;

/** modules/bridge/uart_bridge: one owner of the UART at a time. */
const bridge = { owner: null, ws: null, telnet: null };

const sim = new SimBoard({
    auth: AUTH,
    ports: { http: port, telnet: TELNET_PORT, websocket: WS_PORT },
    bridge: () => bridge,
    onRestart: () => setTimeout(restart, 1000),
    onClose: (kind) => bridge.owner?.kind === kind && bridge.owner.close(),
    log: (text) => log("command", chalk.blue, text),
});

// ---------------------------------------------------------------- app

const app = express();
app.use(fileUpload({ preservePath: true }));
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
        if (sim.accounts[user] !== undefined && sim.accounts[user] === String(q.PASSWORD)) {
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

/** The uploaded files: req.files.myfiles is one file or an array. */
function uploaded(req) {
    const f = req.files && req.files.myfiles;
    return f ? (Array.isArray(f) ? f : [f]) : [];
}

app.post("/updatefw", (req, res) => {
    if (levelOf(req) !== "admin") return refuse(res);
    const [fw] = uploaded(req);
    let status = "no file";
    if (fw) {
        const expected = Number(req.body[fw.name + "S"]);
        status = fw.size > 0 && (!expected || expected === fw.size) ? "ok" : "error";
    }
    log("update", status === "ok" ? chalk.green : chalk.red, `${fw ? `${fw.name} (${fw.size} B)` : "no file"}: ${status}`);
    res.json({ status });
    if (status === "ok") setTimeout(restart, 1000);
});

app.get("/command", (req, res) => {
    const level = levelOf(req);
    if (level === "guest") return refuse(res);
    const cmd = String(req.query.cmd || "");
    const answer = sim.run(cmd, level, { logout: () => sessions.delete(sessionId(req)) });
    if (answer === null) return res.status(400).type("text/plain").send("error: only [ESPxxx] commands are accepted");
    const { code, text } = typeof answer === "string" ? { code: 200, text: answer } : answer;
    log("command", chalk.white, `${cmd} -> ${text.split("\n")[0].slice(0, 100)}`);
    res.status(code).type("text/plain").send(text);
});

// ------------------------------------------------------------- bridge

const UART_TCP = (process.argv.find((a) => a.startsWith("--uart=")) || "").slice("--uart=".length) || process.env.ESP3D_UART;

/** The device behind the UART: echo, or a TCP connection. */
const uart = {
    socket: null,
    rx: "",
    write(bytes) {
        if (!sim.uartOn) return; // [ESP900]DISABLE: bytes to the UART are dropped
        sim.counters.toUart += bytes.length;
        if (UART_TCP) {
            if (!this.socket) this.connect();
            return this.socket.write(bytes);
        }
        this.rx += bytes.toString("latin1");
        const lines = this.rx.split(/\r?\n/);
        this.rx = lines.pop();
        for (const l of lines) this.emit(Buffer.from(`echo: ${l}\r\n`, "latin1"));
    },
    connect() {
        const [host, p] = UART_TCP.split(":");
        this.socket = net.connect(Number(p), host);
        this.socket.on("data", (d) => this.emit(d));
        this.socket.on("error", (e) => log("uart", chalk.red, e.message));
        this.socket.on("close", () => (this.socket = null));
    },
    emit(bytes) {
        if (!sim.uartOn) return;
        sim.counters.fromUart += bytes.length;
        bridge.owner?.send(bytes); // dropped when nobody has the UART
    },
};

function claim(kind, ip, send, close) {
    if (bridge.owner) return false;
    bridge.owner = { kind, ip, send, close };
    log("bridge", chalk.green, `${kind} client ${ip} has the UART`);
    return true;
}

function release(owner) {
    if (bridge.owner !== owner) return;
    bridge.owner = null;
    log("bridge", chalk.yellow, `${owner.kind} client left`);
}

// The simulator keeps its ports: a port changed in the settings is not followed.
function startBridges() {
    if (sim.value("service/websocketp", "enable") === "1") {
        bridge.ws = new WebSocketServer({ port: WS_PORT });
        bridge.ws.on("connection", (ws, req) => {
            const ip = req.socket.remoteAddress.replace(/^::ffff:/, "");
            if (
                !claim(
                    "websocket",
                    ip,
                    (b) => ws.send(b, { binary: true }),
                    () => ws.close()
                )
            ) {
                ws.send(`error: the UART is in use by ${bridge.owner.kind}`);
                return ws.close();
            }
            const owner = bridge.owner;
            ws.on("message", (data) => uart.write(Buffer.from(data)));
            ws.on("close", () => release(owner));
        });
    }
    if (sim.value("service/telnetp", "enable") === "1") {
        bridge.telnet = net.createServer((sock) => {
            const ip = sock.remoteAddress.replace(/^::ffff:/, "");
            if (
                !claim(
                    "telnet",
                    ip,
                    (b) => sock.write(b),
                    () => sock.destroy()
                )
            ) {
                sock.end(`error: the UART is in use by ${bridge.owner.kind}\r\n`);
                return;
            }
            const owner = bridge.owner;
            sock.on("data", (d) => uart.write(d));
            sock.on("close", () => release(owner));
            sock.on("error", () => {});
        });
        bridge.telnet.listen(TELNET_PORT);
    }
}

function stopBridges() {
    bridge.owner?.close();
    bridge.owner = null;
    bridge.ws?.close();
    bridge.ws = null;
    bridge.telnet?.close();
    bridge.telnet = null;
}

/** The board restarts: sessions are lost, bridges restart with their settings. */
function restart() {
    sessions.clear();
    stopBridges();
    startBridges();
    log("restart", chalk.green, "restarted");
}

startBridges();
app.listen(port, () =>
    log(
        "express",
        chalk.green,
        `Bridge simulator on port ${port}: WebSocket ${WS_PORT}, telnet ${TELNET_PORT}, UART ${UART_TCP ? "on TCP " + UART_TCP : "echo"}, authentication ${AUTH ? "on (admin/admin, user/user)" : "off"}`
    )
);
