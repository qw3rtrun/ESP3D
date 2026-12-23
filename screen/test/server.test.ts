/*
 * The bridge simulator (config/server.js) over real sockets: /command like
 * handle-command.cpp, and the telnet and WebSocket bridges like
 * modules/bridge, telnet and websocket.
 */
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
// @ts-expect-error: CommonJS module without type declarations
import { startSimulator } from "../config/server.js";

interface Simulator {
    ports: { http: number; telnet: number; websocket: number };
    bridge: { owner: { kind: string } | null };
    sim: { counters: { toUart: number; fromUart: number }; running: { telnet: number; websocket: number } };
    restart(): Promise<void>;
    close(): Promise<void>;
}

let s: Simulator;
let cookie = "";

beforeEach(async () => {
    s = await startSimulator({ port: 0, telnetPort: 0, wsPort: 0, log: () => {} });
    const res = await fetch(`http://localhost:${s.ports.http}/login?USER=admin&PASSWORD=admin&SUBMIT=yes`);
    cookie = (res.headers.get("set-cookie") || "").split(";")[0];
});

afterEach(async () => {
    await s.close();
});

const command = (query: string, withCookie = true) => fetch(`http://localhost:${s.ports.http}/command?${query}`, { headers: withCookie ? { cookie } : {} });
const cmd = async (c: string) => (await command(`cmd=${encodeURIComponent(c)}`)).text();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A client of the bridge that keeps what it receives. */
interface Client {
    received: string[];
    closed: Promise<void>;
    send(text: string): void;
    close(): void;
}

function telnet(): Promise<Client> {
    return new Promise((resolve) => {
        const sock = net.connect(s.ports.telnet, "127.0.0.1");
        const client: Client = {
            received: [],
            closed: new Promise((r) => sock.on("close", () => r())),
            send: (t) => sock.write(t),
            close: () => sock.destroy(),
        };
        sock.on("data", (d) => client.received.push(d.toString("latin1")));
        sock.on("connect", () => setTimeout(() => resolve(client), 30));
    });
}

/** Nothing listens on the port. */
function refused(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const sock = net.connect(port, "127.0.0.1");
        sock.on("connect", () => {
            sock.destroy();
            resolve(false);
        });
        sock.on("error", () => resolve(true));
    });
}

function websocket(): Promise<Client & { binary: boolean[] }> {
    return new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${s.ports.websocket}/`);
        const client = {
            received: [] as string[],
            binary: [] as boolean[],
            closed: new Promise<void>((r) => ws.on("close", () => r())),
            send: (t: string) => ws.send(t),
            close: () => ws.close(),
        };
        ws.on("message", (d, isBinary) => {
            client.received.push(d.toString());
            client.binary.push(isBinary);
        });
        ws.on("open", () => setTimeout(() => resolve(client), 30));
    });
}

describe("/command", () => {
    it("answers [ESPxxx] in JSON, refuses the rest and guests", async () => {
        expect(JSON.parse(await cmd("[ESP800]")).data.TelnetPort).toBe(String(s.ports.telnet));
        const g28 = await command("cmd=G28");
        expect(g28.status).toBe(400);
        expect(await g28.text()).toBe("error: only [ESPxxx] commands are accepted");
        const guest = await command("cmd=[ESP800]", false);
        expect(guest.status).toBe(401);
        expect(await guest.text()).toBe("Wrong authentication!");
    });

    it("keeps the session alive with ping, and wants a cmd", async () => {
        expect((await command("ping")).status).toBe(200);
        const none = await command("x=1");
        expect(none.status).toBe(400);
        expect(await none.text()).toBe("Invalid command");
    });

    it("answers 401 with JSON to a command above the level", async () => {
        await cmd("[ESP555]userpw");
        await s.restart();
        const res = await fetch(`http://localhost:${s.ports.http}/login?USER=user&PASSWORD=userpw&SUBMIT=yes`);
        const user = (res.headers.get("set-cookie") || "").split(";")[0];
        const refused = await fetch(`http://localhost:${s.ports.http}/command?cmd=${encodeURIComponent("[ESP444]RESTART")}`, { headers: { cookie: user } });
        expect(refused.status).toBe(401);
        expect(JSON.parse(await refused.text())).toEqual({ cmd: "444", status: "error", data: "Wrong authentication level" });
    });
});

describe("the bridges", () => {
    it("echo the UART over telnet, and count the bytes", async () => {
        const t = await telnet();
        expect(s.bridge.owner?.kind).toBe("telnet");
        t.send("M105\n");
        await wait(50);
        expect(t.received.join("")).toBe("echo: M105\r\n");
        expect(s.sim.counters).toEqual({ toUart: 5, fromUart: 12 });
        t.close();
    });

    it("send UART bytes as binary WebSocket frames, batched like uart_bridge", async () => {
        const w = await websocket();
        w.send("a\nb\nc\n");
        await wait(50);
        // three echoed lines within 5 ms: one frame
        expect(w.received).toEqual(["echo: a\r\necho: b\r\necho: c\r\n"]);
        expect(w.binary).toEqual([true]);
        // more than 512 bytes: a full frame at once, then the rest
        w.send("x".repeat(600) + "\n");
        await wait(50);
        expect(w.received.slice(1).map((r) => r.length)).toEqual([512, 600 + 8 - 512]);
        w.close();
    });

    it("refuse a second client: the same kind, then the other kind", async () => {
        const t = await telnet();
        const t2 = await telnet();
        await t2.closed;
        expect(t2.received.join("")).toBe("error: another client is already connected\r\n");
        const w = await websocket();
        await w.closed;
        expect(w.received).toEqual(["error: the UART is in use by telnet"]);
        expect(w.binary).toEqual([false]);
        t.close();
        await t.closed;
        await wait(30);
        const w2 = await websocket();
        expect(s.bridge.owner?.kind).toBe("websocket");
        const t3 = await telnet();
        await t3.closed;
        expect(t3.received.join("")).toBe("error: the UART is in use by websocket\r\n");
        w2.close();
    });

    it("close the client with [ESP130]CLOSE and [ESP160]CLOSE", async () => {
        const t = await telnet();
        expect(JSON.parse(await cmd("[ESP130]CLOSE")).data).toBe("ok");
        await t.closed;
        await wait(30);
        expect(s.bridge.owner).toBeNull();
        const w = await websocket();
        expect(JSON.parse(await cmd("[ESP420]")).data).toContainEqual({ id: "UART client", value: "websocket" });
        await cmd("[ESP160]CLOSE");
        await w.closed;
    });

    it("drop what the UART sends while [ESP900]DISABLE", async () => {
        const t = await telnet();
        await cmd("[ESP900]DISABLE");
        t.send("M105\n");
        await wait(50);
        expect(t.received).toEqual([]);
        expect(s.sim.counters.toUart).toBe(0);
        t.close();
    });

    it("stop with the network and start again on the port setting", async () => {
        const t = await telnet();
        await cmd("[ESP115]OFF");
        await t.closed;
        await wait(30);
        expect(await refused(s.ports.telnet)).toBe(true);
        expect(s.sim.running).toMatchObject({ telnet: 0, websocket: 0 });
        await cmd("[ESP115]ON");
        await wait(50);
        const t2 = await telnet();
        expect(s.bridge.owner?.kind).toBe("telnet");
        t2.close();
    });
});

describe("the log", () => {
    it("has every /command request at info, and the bridges' bytes at debug", async () => {
        const lines: string[] = [];
        const own: Simulator = await startSimulator({
            port: 0,
            telnetPort: 0,
            wsPort: 0,
            logLevel: "debug",
            log: (level: string, tag: string, text: string) => lines.push(`${level} [${tag}] ${text}`),
        });
        try {
            const res = await fetch(`http://localhost:${own.ports.http}/login?USER=admin&PASSWORD=admin&SUBMIT=yes`);
            const admin = { cookie: (res.headers.get("set-cookie") || "").split(";")[0] };
            await fetch(`http://localhost:${own.ports.http}/command?cmd=${encodeURIComponent("[ESP111]")}`, { headers: admin });
            await fetch(`http://localhost:${own.ports.http}/command?cmd=G28`, { headers: admin });
            await fetch(`http://localhost:${own.ports.http}/command?ping`, { headers: admin });
            await fetch(`http://localhost:${own.ports.http}/command?cmd=${encodeURIComponent("[ESP800]")}`);
            expect(lines).toContain('info [command] admin "[ESP111]" -> 200 {"cmd":"111","status":"ok","data":"192.168.1.57"}');
            expect(lines).toContain('info [command] admin "G28" -> 400 error: only [ESPxxx] commands are accepted');
            expect(lines).toContain("info [command] admin ping -> 200");
            expect(lines).toContain('info [command] guest "[ESP800]" -> 401 Wrong authentication!');

            const sock = net.connect(own.ports.telnet, "127.0.0.1");
            await new Promise((r) => sock.on("connect", r));
            await wait(30);
            sock.write("M105\n");
            await wait(50);
            sock.destroy();
            expect(lines).toContain("debug [bridge] telnet -> UART 5 B: M105\\n");
            expect(lines).toContain("debug [bridge] UART -> telnet 12 B: echo: M105\\r\\n");
        } finally {
            await own.close();
        }
    });

    it("leaves the bytes out at info", async () => {
        const lines: string[] = [];
        const own: Simulator = await startSimulator({ port: 0, telnetPort: 0, wsPort: 0, log: (level: string) => lines.push(level) });
        try {
            const sock = net.connect(own.ports.telnet, "127.0.0.1");
            await new Promise((r) => sock.on("connect", r));
            await wait(30);
            sock.write("M105\n");
            await wait(50);
            sock.destroy();
            await wait(30);
            expect(lines.length).toBeGreaterThan(0);
            expect(lines).not.toContain("debug");
        } finally {
            await own.close();
        }
    });
});

describe("the UART target", () => {
    it("is the Marlin emulator with uart: marlin, its lines back over the WebSocket", async () => {
        await s.close();
        s = await startSimulator({ port: 0, telnetPort: 0, wsPort: 0, uart: "marlin", log: () => {} });
        const ws = await websocket();
        ws.send("M104 S200\nM105\n");
        await wait(100);
        const text = ws.received.join("");
        expect(text).toMatch(/^ok\n/);
        expect(text).toMatch(/ok T:22\.00 \/200\.00 B:22\.00 \/0\.00 /);
        expect(ws.binary.every((b) => b)).toBe(true);
        ws.close();
    });

    it("refuses an unknown target", async () => {
        await expect(startSimulator({ port: 0, telnetPort: 0, wsPort: 0, uart: "klipper", log: () => {} })).rejects.toThrow(/uart/);
    });

    it("picks the app [ESP800] reports: marlin with the Marlin emulator, else generic", async () => {
        expect(JSON.parse(await cmd("[ESP800]")).data.Screen).toBe("generic");
        await s.close();
        s = await startSimulator({ port: 0, telnetPort: 0, wsPort: 0, uart: "marlin", log: () => {} });
        const res = await fetch(`http://localhost:${s.ports.http}/login?USER=admin&PASSWORD=admin&SUBMIT=yes`);
        cookie = (res.headers.get("set-cookie") || "").split(";")[0];
        expect(JSON.parse(await cmd("[ESP800]")).data.Screen).toBe("marlin");
    });
});
