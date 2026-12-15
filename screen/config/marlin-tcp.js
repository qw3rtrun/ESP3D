const net = require("net");
const { EventEmitter } = require("events");

/*
 * A real Marlin behind a TCP port, for the ESP3D simulator (config/server.js):
 * Marlin's own simulator (MarlinSimulator, its serial port on TCP) or a
 * serial-to-TCP bridge to a printer. Same interface as the emulator in
 * config/marlin.js: process(line) sends a G-code line, and a "line" event
 * comes for every line the printer prints. Like the board's serial port, the
 * connection stays open and is re-opened if it drops.
 */
const RETRY_MS = 2000;

class MarlinTcp extends EventEmitter {
    /** @param {string} address "host:port" or "port" */
    constructor(address, log = () => {}) {
        super();
        const [host, port] = address.includes(":") ? address.split(":") : ["127.0.0.1", address];
        this.host = host || "127.0.0.1";
        this.port = Number(port);
        this.log = log;
        this.rx = "";
        this.socket = null;
        this.connected = false;
        this.stopped = false;
        this.connect();
    }

    connect() {
        const s = net.connect(this.port, this.host);
        this.socket = s;
        s.setNoDelay(true);
        s.on("connect", () => {
            this.connected = true;
            this.rx = "";
            this.log(`connected to Marlin at ${this.host}:${this.port}`);
        });
        s.on("data", (data) => {
            this.rx += data.toString("utf8");
            const lines = this.rx.split("\n");
            this.rx = lines.pop();
            for (const l of lines) {
                const line = l.replace(/\r$/, "");
                if (line.trim()) this.emit("line", line);
            }
        });
        s.on("error", (e) => {
            if (this.connected || !this.warned) this.log(`Marlin at ${this.host}:${this.port}: ${e.code || e.message}, retrying`);
            this.warned = true;
        });
        s.on("close", () => {
            if (this.connected) this.log(`Marlin at ${this.host}:${this.port} closed, retrying`);
            this.connected = false;
            if (!this.stopped) setTimeout(() => this.connect(), RETRY_MS);
        });
    }

    /** One G-code line to the printer; dropped while not connected (like a dead serial line). */
    process(line) {
        if (this.connected) this.socket.write(String(line).trim() + "\n");
        else this.log(`not connected to Marlin, dropped: ${line}`);
    }

    stop() {
        this.stopped = true;
        this.socket && this.socket.destroy();
    }
}

module.exports = { MarlinTcp };
