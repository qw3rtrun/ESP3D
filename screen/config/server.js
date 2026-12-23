const express = require("express");
const fileUpload = require("express-fileupload");
const chalk = require("chalk");
const crypto = require("crypto");
const net = require("net");
const { WebSocketServer } = require("ws");
const { SimBoard } = require("./simboard");
const { Marlin } = require("./targets/marlin");

/*
 * Bridge simulator for development (npm run server / npm run dev), on :8090.
 * The Vite dev server forwards the firmware's URLs here (config/vite.config.mts).
 *
 * It answers like the firmware's HTTP handlers (esp3d/src/modules/http/handlers):
 *   /login     handle-login.cpp     admin/admin and user/user, ESPSESSIONID cookie
 *   /updatefw  upload-updatefw.cpp  admin only; "restarts" (forgets the sessions)
 *   /command   handle-command.cpp   [ESPxxx] only (anything else: 400), ping;
 *                                   every command of docs/Commands.md (simboard.js)
 *
 * The bridges, one client at a time across both, like modules/bridge:
 *   WebSocket on :8282 ([ESP161]): text or binary in, UART bytes out as binary
 *   telnet (raw TCP) on :2323 ([ESP131], 23 on the board)
 * They run like the board's: from the settings at boot, with the network
 * ([ESP110], [ESP115]); a port change applies at the restart. A refused
 * client gets the firmware's error and is closed. UART bytes go to the client
 * in batches, after 5 ms or at 512 bytes (uart_bridge.cpp).
 * The device behind the UART (--uart=, or ESP3D_UART) is the target the web
 * app is for: by default an echo of each line ("echo: <line>", generic);
 * "marlin", the Marlin emulator (config/targets/marlin.js); "<host:port>", a
 * TCP connection to that address, e.g. a serial-to-TCP tool or a firmware
 * simulator (MarlinSimulator).
 */

/** uart_bridge.cpp: BRIDGE_BATCH_MS and the size of its buffer */
const BATCH_MS = 5;
const BATCH_SIZE = 512;

const quiet = () => {};

/** Log levels: a message is shown when its level is at most the chosen one. */
const LEVELS = { error: 0, info: 1, debug: 2 };

/** Bytes as text for the log: printable ASCII as it is, the rest escaped (\r, \n, \xNN). */
function preview(bytes, max = 120) {
    let out = "";
    for (const b of bytes.subarray(0, max)) {
        if (b === 0x0a) out += "\\n";
        else if (b === 0x0d) out += "\\r";
        else if (b === 0x09) out += "\\t";
        else if (b === 0x5c) out += "\\\\";
        else if (b >= 0x20 && b < 0x7f) out += String.fromCharCode(b);
        else out += "\\x" + b.toString(16).padStart(2, "0");
    }
    return bytes.length > max ? out + "…" : out;
}

/** A TCP port nobody listens on. */
function freePort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer().listen(0, () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
        s.once("error", reject);
    });
}

/**
 * Starts the simulator. opts: port (HTTP), telnetPort, wsPort (0: any free
 * port), uart ("" for the echo, "marlin" or "host:port"), screen ([ESP800]
 * Screen, by default "marlin" with the Marlin emulator, else "generic"), logLevel ("error", "info"
 * (default) or "debug": every /command request is info, the bytes over the
 * bridges are debug), log(level, tag, text) to take the messages instead of
 * the console. Resolves with { sim, bridge, ports, restart(), close() }.
 */
async function startSimulator(opts = {}) {
    const shown = LEVELS[opts.logLevel || "info"] ?? LEVELS.info;
    const COLORS = { error: chalk.red, info: (t) => t, debug: chalk.gray };
    /** log(level, tag, text), or log(level, tag, color, text) for the console's color */
    const log = (level, tag, color, text) => {
        if (text === undefined) [color, text] = [COLORS[level], color];
        if (LEVELS[level] > shown) return;
        if (opts.log) return opts.log(level, tag, text);
        const time = new Date().toISOString().slice(11, 23);
        console.log(chalk.gray(time) + " " + color(`${level.toUpperCase().padEnd(5)} [${tag}] ${text}`));
    };
    const UART_TARGET = opts.uart || "";
    const UART_TCP = UART_TARGET.includes(":") ? UART_TARGET : "";
    if (UART_TARGET && !UART_TCP && UART_TARGET !== "marlin") throw new Error(`uart: "", "marlin" or host:port, not "${UART_TARGET}"`);

    // ------------------------------------------------------- sessions

    const sessions = new Map(); // ESPSESSIONID -> "admin" | "user"

    function sessionId(req) {
        const m = /(?:^|;\s*)ESPSESSIONID=([^;]*)/.exec(req.headers.cookie || "");
        return m ? m[1] : "";
    }

    /** AuthenticationService::getAuthenticatedLevel */
    function levelOf(req) {
        return sessions.get(sessionId(req)) || "guest";
    }

    function refuse(res) {
        res.status(401).type("text/plain").send("Wrong authentication!");
    }

    // --------------------------------------------------------- bridge

    /** modules/bridge/uart_bridge: one owner of the UART at a time. */
    const bridge = { owner: null, ws: null, telnet: null };

    /** The device behind the UART: echo, the Marlin emulator, or a TCP connection. */
    const uart = {
        socket: null,
        line: "",
        marlin: null,
        /** bytes from the owner, who: its kind */
        write(bytes, who) {
            if (!sim.uartOn) {
                // [ESP900]DISABLE: nothing reaches the UART
                log("debug", "bridge", `${who} -> UART ${bytes.length} B dropped (UART off): ${preview(bytes)}`);
                return;
            }
            log("debug", "bridge", `${who} -> UART ${bytes.length} B: ${preview(bytes)}`);
            sim.counters.toUart += bytes.length;
            if (UART_TCP) {
                if (!this.socket) this.connect();
                return this.socket.write(bytes);
            }
            this.line += bytes.toString("latin1");
            const lines = this.line.split(/\r?\n/);
            this.line = lines.pop();
            if (UART_TARGET === "marlin") {
                if (!this.marlin) {
                    this.marlin = new Marlin();
                    this.marlin.on("line", (l) => rx.receive(Buffer.from(`${l}\n`, "latin1")));
                }
                for (const l of lines) this.marlin.process(l);
                return;
            }
            for (const l of lines) rx.receive(Buffer.from(`echo: ${l}\r\n`, "latin1"));
        },
        connect() {
            const [host, p] = UART_TCP.split(":");
            this.socket = net.connect(Number(p), host);
            this.socket.on("data", (d) => rx.receive(d));
            this.socket.on("error", (e) => log("error", "uart", e.message));
            this.socket.on("close", () => (this.socket = null));
        },
        end() {
            this.socket?.destroy();
            this.socket = null;
            this.marlin?.stop();
            this.marlin = null;
        },
    };

    /** UartBridge::handle and flush: what the UART sends, batched for the owner. */
    const rx = {
        chunks: [],
        size: 0,
        timer: null,
        receive(bytes) {
            if (!sim.uartOn) return;
            sim.counters.fromUart += bytes.length;
            let rest = bytes;
            while (rest.length) {
                const part = rest.subarray(0, BATCH_SIZE - this.size);
                rest = rest.subarray(part.length);
                this.chunks.push(part);
                this.size += part.length;
                if (this.size === BATCH_SIZE) this.flush();
            }
            if (this.size && !this.timer) this.timer = setTimeout(() => this.flush(), BATCH_MS);
        },
        flush() {
            const data = Buffer.concat(this.chunks);
            this.clear();
            if (!data.length) return;
            const owner = bridge.owner;
            log("debug", "bridge", `UART -> ${owner ? owner.kind : "nobody"} ${data.length} B${owner ? "" : " dropped"}: ${preview(data)}`);
            owner?.send(data);
        },
        /** claim() and release(): what the UART sent before belongs to nobody */
        clear() {
            clearTimeout(this.timer);
            this.timer = null;
            this.chunks = [];
            this.size = 0;
        },
    };

    /**
     * telnet_server.cpp and websocket_server.cpp: the same kind already has a
     * client, or the other kind has the UART: the reason, else claim it.
     */
    function claim(kind, ip, send, close) {
        if (bridge.owner?.kind === kind) return "error: another client is already connected";
        if (bridge.owner) return `error: the UART is in use by ${bridge.owner.kind}`;
        bridge.owner = { kind, ip, send, close };
        rx.clear();
        log("info", "bridge", chalk.green, `${kind} client ${ip} has the UART`);
        return "";
    }

    function release(owner) {
        if (bridge.owner !== owner) return;
        bridge.owner = null;
        rx.clear();
        log("info", "bridge", chalk.yellow, `${owner.kind} client left`);
    }

    const ipOf = (socket) => (socket.remoteAddress || "").replace(/^::ffff:/, "");

    function listening(server, kind, port) {
        return new Promise((resolve) => {
            server.once("listening", () => resolve(server.address().port));
            server.once("error", (e) => {
                log("error", "bridge", `${kind} on port ${port}: ${e.message}`);
                resolve(0);
            });
        });
    }

    /** NetServices::begin: the bridges that run (sim.running), on their ports. */
    async function startBridges() {
        const started = [];
        if (sim.running.websocket) {
            const ws = new WebSocketServer({ port: sim.running.websocket });
            bridge.ws = ws;
            ws.on("connection", (socket, req) => {
                socket.on("error", quiet);
                const reason = claim(
                    "websocket",
                    ipOf(req.socket),
                    (b) => socket.send(b, { binary: true }),
                    () => socket.close()
                );
                if (reason) {
                    socket.send(reason);
                    return socket.close();
                }
                const mine = bridge.owner;
                socket.on("message", (data) => bridge.owner === mine && uart.write(Buffer.from(data), "websocket"));
                socket.on("close", () => release(mine));
            });
            started.push(listening(ws, "websocket", sim.running.websocket).then((p) => (sim.running.websocket = p)));
        }
        if (sim.running.telnet) {
            const server = net.createServer((sock) => {
                sock.setNoDelay(true);
                sock.on("error", quiet);
                const reason = claim(
                    "telnet",
                    ipOf(sock),
                    (b) => sock.write(b),
                    () => sock.destroy()
                );
                if (reason) return void sock.end(reason + "\r\n");
                const mine = bridge.owner;
                sock.on("data", (d) => bridge.owner === mine && uart.write(d, "telnet"));
                sock.on("close", () => release(mine));
            });
            bridge.telnet = server;
            server.listen(sim.running.telnet);
            started.push(listening(server, "telnet", sim.running.telnet).then((p) => (sim.running.telnet = p)));
        }
        await Promise.all(started);
    }

    /** NetServices::end: the clients are closed, the bridges stop. */
    async function stopBridges() {
        const owner = bridge.owner;
        bridge.owner = null;
        rx.clear();
        owner?.close();
        const closing = [];
        if (bridge.ws) {
            for (const c of bridge.ws.clients) c.terminate();
            closing.push(new Promise((r) => bridge.ws.close(r)));
        }
        if (bridge.telnet) closing.push(new Promise((r) => bridge.telnet.close(r)));
        bridge.ws = null;
        bridge.telnet = null;
        await Promise.all(closing);
    }

    // serialized: a restart waits for the one before
    let pending = Promise.resolve();
    const restartBridges = () => (pending = pending.then(stopBridges).then(startBridges));

    /** The board restarts: sessions are lost, the bridges start from the settings. */
    function restart() {
        sessions.clear();
        sim.boot();
        log("info", "restart", chalk.green, "restarted");
        return restartBridges();
    }

    // ------------------------------------------------------------ app

    const app = express();
    app.use(fileUpload({ preservePath: true }));
    app.use((req, res, next) => {
        res.set("Cache-Control", "no-cache");
        next();
    });

    app.get("/login", (req, res) => {
        const q = req.query;
        if (q.DISCONNECT === "YES") {
            sessions.delete(sessionId(req));
            log("info", "login", chalk.magenta, "disconnected");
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
                log("info", "login", chalk.magenta, `logged in as ${user}`);
            } else {
                log("info", "login", chalk.red, `wrong password for "${user}"`);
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
            // upload-updatefw.cpp: no bigger than ESP3DHal::maxUpdateSize()
            status = fw.size > 0 && fw.size <= sim.updateSize && (!expected || expected === fw.size) ? "ok" : "error";
        }
        log("info", "update", status === "ok" ? chalk.green : chalk.red, `${fw ? `${fw.name} (${fw.size} B)` : "no file"}: ${status}`);
        res.json({ status });
        if (status === "ok") setTimeout(restart, 1000);
    });

    /** handle-command.cpp */
    app.get("/command", (req, res) => {
        const level = levelOf(req);
        const cmd = req.query.cmd === undefined ? undefined : String(req.query.cmd);
        const ping = req.query.ping !== undefined || req.query.PING !== undefined;
        /** one line per request: what was asked, by whom, and the answer */
        const answered = (code, text) => {
            const asked = cmd !== undefined ? JSON.stringify(cmd) : ping ? "ping" : "(no cmd)";
            const shown = text.replace(/\n+$/, "");
            const color = code === 200 ? chalk.white : chalk.yellow;
            log("info", "command", color, `${level} ${asked} -> ${code}${shown ? " " + (shown.length > 200 ? shown.slice(0, 200) + "…" : shown) : ""}`);
            res.status(code).type("text/plain").send(text);
        };
        if (level === "guest") return answered(401, "Wrong authentication!");
        if (cmd === undefined) {
            if (ping) return answered(200, ""); // keeps the session alive
            return answered(400, "Invalid command");
        }
        const answer = sim.run(cmd, level, { logout: () => sessions.delete(sessionId(req)) });
        if (answer === null) return answered(400, "error: only [ESPxxx] commands are accepted");
        const { code, text } = typeof answer === "string" ? { code: 200, text: answer } : answer;
        answered(code, text);
    });

    // ----------------------------------------------------------- start

    const http = await new Promise((resolve, reject) => {
        const s = app.listen(opts.port ?? 8090, () => resolve(s));
        s.once("error", reject);
    });
    const httpPort = http.address().port;
    // 0: a free port, which the port setting then holds
    const ports = { http: httpPort, telnet: opts.telnetPort ?? 2323, websocket: opts.wsPort ?? 8282 };
    if (!ports.telnet) ports.telnet = await freePort();
    if (!ports.websocket) ports.websocket = await freePort();
    const sim = new SimBoard({
        ports,
        // the app the firmware would serve: the one for the target behind the UART
        screen: opts.screen || (UART_TARGET === "marlin" ? "marlin" : "generic"),
        bridge: () => bridge,
        onRestart: () => setTimeout(restart, 1000),
        onNetwork: () => restartBridges(),
        onClose: (kind) => bridge.owner?.kind === kind && bridge.owner.close(),
        log: (text) => log("info", "setting", chalk.blue, text),
    });
    await startBridges();

    return {
        sim,
        bridge,
        ports,
        restart,
        async close() {
            await pending;
            await stopBridges();
            uart.end();
            http.closeAllConnections?.();
            await new Promise((r) => http.close(r));
        },
    };
}

module.exports = { startSimulator };

if (require.main === module) {
    const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || "").slice(name.length + 3);
    const uart = arg("uart") || process.env.ESP3D_UART || "";
    // --log=debug (or ESP3D_LOG=debug) shows the bytes over the bridges too
    const logLevel = (arg("log") || process.env.ESP3D_LOG || "info").toLowerCase();
    if (!(logLevel in LEVELS)) {
        console.error(`--log: error, info or debug, not "${logLevel}"`);
        process.exit(1);
    }
    startSimulator({
        port: Number(process.env.ESP3D_PORT) || 8090,
        telnetPort: Number(process.env.ESP3D_TELNET_PORT) || 2323,
        wsPort: Number(process.env.ESP3D_WS_PORT) || 8282,
        uart,
        logLevel,
    }).then(({ ports }) =>
        console.log(
            chalk.green(
                `[express] Bridge simulator on port ${ports.http}: WebSocket ${ports.websocket}, telnet ${ports.telnet}, UART ${uart === "marlin" ? "Marlin emulator" : uart ? "on TCP " + uart : "echo"}, admin/admin and user/user, log level ${logLevel}`
            )
        )
    );
}
