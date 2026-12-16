/* ESP commands client: the request, errors, answer formatting, the log cap. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "../src/core/espauth";
import { addTermLines, clearTerminal, formatAnswer, HttpEspCommands, TERM_LINES, terminal } from "../src/core/espcmd";

describe("HTTP commands", () => {
    afterEach(() => vi.unstubAllGlobals());
    const stub = (status: number, body: string) => {
        const fn = vi.fn(async (_url: string) => new Response(body, { status }));
        vi.stubGlobal("fetch", fn);
        return () => fn.mock.calls.map((c) => String(c[0]));
    };

    it("sends the command, encoded, and returns the answer", async () => {
        const urls = stub(200, "192.168.1.57\n");
        expect(await new HttpEspCommands().send("[ESP111]ALL json=yes")).toBe("192.168.1.57\n");
        expect(urls()).toEqual(["/command?cmd=%5BESP111%5DALL+json%3Dyes"]);
    });

    it("throws AuthError on 401 and an error otherwise", async () => {
        stub(401, "Wrong authentication!");
        await expect(new HttpEspCommands().send("[ESP420]")).rejects.toBeInstanceOf(AuthError);
        stub(400, "error: only [ESPxxx] commands are accepted\n");
        await expect(new HttpEspCommands().send("G28")).rejects.toThrow("error: only [ESPxxx] commands are accepted");
        stub(500, "");
        await expect(new HttpEspCommands().send("[ESP420]")).rejects.toThrow("The board answered 500");
    });
});

describe("answers", () => {
    it("pretty-prints JSON and leaves text alone", () => {
        expect(formatAnswer('{"cmd":"111","status":"ok","data":"1.2.3.4"}')).toBe('{\n  "cmd": "111",\n  "status": "ok",\n  "data": "1.2.3.4"\n}');
        expect(formatAnswer("[List of ESP3D commands]\n[ESP] (id) - help\nok\n")).toBe("[List of ESP3D commands]\n[ESP] (id) - help\nok");
        expect(formatAnswer("192.168.1.57\n")).toBe("192.168.1.57");
    });

    it("keeps the last 300 lines", () => {
        clearTerminal();
        addTermLines("a\nb", "ok");
        expect(terminal.lines).toEqual([
            { text: "a", kind: "ok" },
            { text: "b", kind: "ok" },
        ]);
        addTermLines(Array.from({ length: TERM_LINES }, (_, i) => `line ${i}`).join("\n"), "ok");
        expect(terminal.lines).toHaveLength(TERM_LINES);
        expect(terminal.lines[0].text).toBe("line 0");
        clearTerminal();
        expect(terminal.lines).toEqual([]);
    });
});
