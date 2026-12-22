const express = require("express");
const fileUpload = require("express-fileupload");
const chalk = require("chalk");
const crypto = require("crypto");
const net = require("net");
const { WebSocketServer } = require("ws");
const { SimBoard } = require("./simboard");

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
 * The UART behind them echoes each line back ("echo: <line>"), or with
 * --uart=<host:port> (or ESP3D_UART) is a TCP connection to that address,
 * e.g. a serial-to-TCP tool or a firmware simulator.
 */

/** uart_bridge.cpp: BRIDGE_BATCH_MS and the size of its buffer */
const BATCH_MS = 5;
const BATCH_SIZE = 512;

const quiet = () => {};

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
 * port), uart ("host:port" or "" for the echo), log(tag, color, text).
 * Resolves with { sim, bridge, ports, restart(), close() }.
 */
async function startSimulator(opts = {}) {
    const log = opts.log || ((tag, color, text) => console.log(color(`[${tag}] ${text}`)));
    const UART_TCP = opts.uart || "";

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

    /** The device behind the UART: echo, or a TCP connection. */
    const uart = {
        socket: null,
        line: "",
        write(bytes) {
            if (!sim.uartOn) return; // [ESP900]DISABLE: nothing reaches the UART
            sim.counters.toUart += bytes.length;
            if (UART_TCP) {
                if (!this.socket) this.connect();
                return this.socket.write(bytes);
            }
            this.line += bytes.toString("latin1");
            const lines = this.line.split(/\r?\n/);
            this.line = lines.pop();
            for (const l of lines) rx.receive(Buffer.from(`echo: ${l}\r\n`, "latin1"));
        },
        connect() {
            const [host, p] = UART_TCP.split(":");
            this.socket = net.connect(Number(p), host);
            this.socket.on("data", (d) => rx.receive(d));
            this.socket.on("error", (e) => log("uart", chalk.red, e.message));
            this.socket.on("close", () => (this.socket = null));
        },
        end() {
            this.socket?.destroy();
            this.socket = null;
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
            if (data.length) bridge.owner?.send(data); // no owner: dropped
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
        log("bridge", chalk.green, `${kind} client ${ip} has the UART`);
        return "";
    }

    function release(owner) {
        if (bridge.owner !== owner) return;
        bridge.owner = null;
        rx.clear();
        log("bridge", chalk.yellow, `${owner.kind} client left`);
    }

    const ipOf = (socket) => (socket.remoteAddress || "").replace(/^::ffff:/, "");

    function listening(server, kind, port) {
        return new Promise((resolve) => {
            server.once("listening", () => resolve(server.address().port));
            server.once("error", (e) => {
                log("bridge", chalk.red, `${kind} on port ${port}: ${e.message}`);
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
                socket.on("message", (data) => bridge.owner === mine && uart.write(Buffer.from(data)));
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
                sock.on("data", (d) => bridge.owner === mine && uart.write(d));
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
        log("restart", chalk.green, "restarted");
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

    /** handle-command.cpp */
    app.get("/command", (req, res) => {
        const level = levelOf(req);
        if (level === "guest") return refuse(res);
        if (req.query.cmd === undefined) {
            if (req.query.ping !== undefined || req.query.PING !== undefined) return res.status(200).end(); // keeps the session alive
            return res.status(400).type("text/plain").send("Invalid command");
        }
        const cmd = String(req.query.cmd);
        const answer = sim.run(cmd, level, { logout: () => sessions.delete(sessionId(req)) });
        if (answer === null) return res.status(400).type("text/plain").send("error: only [ESPxxx] commands are accepted");
        const { code, text } = typeof answer === "string" ? { code: 200, text: answer } : answer;
        log("command", chalk.white, `${cmd} -> ${text.split("\n")[0].slice(0, 100)}`);
        res.status(code).type("text/plain").send(text);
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
        bridge: () => bridge,
        onRestart: () => setTimeout(restart, 1000),
        onNetwork: () => restartBridges(),
        onClose: (kind) => bridge.owner?.kind === kind && bridge.owner.close(),
        log: (text) => log("command", chalk.blue, text),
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
    const uart = (process.argv.find((a) => a.startsWith("--uart=")) || "").slice("--uart=".length) || process.env.ESP3D_UART || "";
    startSimulator({
        port: Number(process.env.ESP3D_PORT) || 8090,
        telnetPort: Number(process.env.ESP3D_TELNET_PORT) || 2323,
        wsPort: Number(process.env.ESP3D_WS_PORT) || 8282,
        uart,
    }).then(({ ports }) =>
        console.log(
            chalk.green(
                `[express] Bridge simulator on port ${ports.http}: WebSocket ${ports.websocket}, telnet ${ports.telnet}, UART ${uart ? "on TCP " + uart : "echo"}, admin/admin and user/user`
            )
        )
    );
}
