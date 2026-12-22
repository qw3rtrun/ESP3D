/* The board model: settings parsing and checks, loading, writing, scan, restart. */
import { describe, expect, it } from "vitest";
import { Board, command, CommandError, escapeParam, HIDDEN_PASSWORD, invalid, parseSetting, Setting } from "../src/core/board";
import { AuthError } from "../src/core/espauth";
import { cmds, restartCount, setUartOwner, sim } from "./helpers";

const loaded = async () => {
    const b = new Board();
    await b.loadSettings();
    return b;
};

describe("settings", () => {
    it("parses [ESP400]'s entries", () => {
        expect(parseSetting({ F: "uart/uart", P: "19", T: "B", V: "28", H: "framing", O: [{ "8N1": "28" }, { "7E1": "26" }] })).toEqual({
            group: "uart/uart",
            id: 19,
            type: "B",
            value: "28",
            name: "framing",
            restart: false,
            options: [
                { label: "8N1", value: "28" },
                { label: "7E1", value: "26" },
            ],
            max: undefined,
            min: undefined,
            min2: undefined,
        });
        const pwd = parseSetting({ F: "network/sta", P: "126", T: "S", V: "********", H: "pwd", R: "1", S: "64", M: "8", MS: "0" });
        expect([pwd.restart, pwd.max, pwd.min, pwd.min2]).toEqual([true, 64, 8, 0]);
    });

    it("checks values like the firmware", () => {
        const s = (x: Partial<Setting>): Setting => ({ group: "g", id: 1, type: "S", value: "", name: "n", restart: false, ...x });
        expect(invalid(s({ type: "A" }), "192.168.1.300")).toBe("Not an IP address");
        expect(invalid(s({ type: "A" }), "10.0.0.1")).toBe("");
        expect(invalid(s({ type: "I", min: 1, max: 65535 }), "0")).toBe("At least 1");
        expect(invalid(s({ type: "I", min: 1, max: 65535 }), "70000")).toBe("At most 65535");
        expect(invalid(s({ type: "I" }), "8a")).toBe("Not a number");
        expect(invalid(s({ min: 8, min2: 0, max: 64 }), "short")).toBe("At least 8 characters");
        expect(invalid(s({ min: 8, min2: 0, max: 64 }), "")).toBe("");
        expect(invalid(s({ max: 3 }), "four")).toBe("At most 3 characters");
        expect(invalid(s({ options: [{ label: "a", value: "1" }] }), "2")).toBe("Pick a value");
    });

    it("escapes spaces and backslashes for get_param", () => {
        expect(escapeParam("my box\\1")).toBe("my\\ box\\\\1");
    });

    it("loads them, all of [ESP400]", async () => {
        const b = await loaded();
        expect(b.settings!.length).toBe(sim().settings.length);
        expect(b.setting("uart/uart", "baud")!.value).toBe("115200");
        expect(b.setting("network/sta", "pwd")!.value).toBe(HIDDEN_PASSWORD);
    });

    it("writes one with [ESP401], escaped, and keeps the model in step", async () => {
        const b = await loaded();
        await b.write(b.setting("network/sta", "SSID")!, "my box");
        expect(cmds().sent[cmds().sent.length - 1]).toBe("[ESP401]P=93 T=S V=my\\ box");
        expect(sim().value("network/sta", "SSID")).toBe("my box");
        expect(b.setting("network/sta", "SSID")!.value).toBe("my box");
        await b.write(b.setting("network/sta", "pwd")!, "new secret");
        expect(b.setting("network/sta", "pwd")!.value).toBe(HIDDEN_PASSWORD);
    });

    it("throws what the firmware refuses", async () => {
        const b = await loaded();
        await expect(b.write(b.setting("uart/uart", "baud")!, "7")).rejects.toThrow(CommandError);
        await expect(b.write(b.setting("uart/uart", "baud")!, "7")).rejects.toThrow("Invalid value for T");
        cmds().level = "user";
        await expect(b.write(b.setting("uart/uart", "baud")!, "9600")).rejects.toBeInstanceOf(AuthError);
    });

    it("says when a login is needed, and the error otherwise", async () => {
        cmds().level = "guest";
        const b = new Board();
        await b.loadSettings();
        expect([b.settings, b.error]).toEqual([null, "login"]);
        cmds().level = "admin";
        await b.loadSettings();
        expect(b.error).toBe("");
    });
});

describe("info, status, scan, restart", () => {
    it("reads [ESP800]", async () => {
        setUartOwner({ kind: "telnet", ip: "10.0.0.9" });
        const b = new Board();
        await b.loadInfo();
        expect(b.info).toEqual({
            version: "3.0.0-minimal",
            hostname: "esp3d",
            wifiMode: "STA",
            setup: false,
            authentication: true,
            telnetPort: 23,
            webSocketPort: 8282,
            uartClient: "telnet",
            webUpdate: true,
        });
    });

    it("reads [ESP420]", async () => {
        const b = new Board();
        await b.loadStatus();
        expect(b.status!.find((i) => i.id === "UART")!.value).toBe("115200 8N1, TX GPIO1 RX GPIO3");
    });

    it("scans, best signal first, one entry per name", async () => {
        expect(await new Board().scan()).toEqual([
            { ssid: "Workshop", signal: 88, secure: true },
            { ssid: "Guest", signal: 61, secure: false },
            { ssid: 'Neighbour "5G"', signal: 34, secure: true },
        ]);
    });

    it("restarts", async () => {
        await new Board().restart();
        expect(restartCount()).toBe(1);
    });

    it("rejects an answer that is not JSON", async () => {
        cmds().send = async () => "Invalid Command: [ESP800]\n";
        await expect(command("[ESP800]")).rejects.toThrow("Bad answer to [ESP800]");
    });

    it("notifies subscribers", async () => {
        const b = new Board();
        let n = 0;
        const off = b.subscribe(() => n++);
        await b.loadInfo();
        off();
        await b.loadInfo();
        expect(n).toBe(1);
    });
});
