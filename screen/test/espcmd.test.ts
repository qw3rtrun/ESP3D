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
        expect(await new HttpEspCommands().send("[ESP111]ALL")).toBe("192.168.1.57\n");
        expect(urls()).toEqual(["/command?cmd=%5BESP111%5DALL"]);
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
    it("shows the data: text, lists as lines, the rest pretty-printed", () => {
        expect(formatAnswer('{"cmd":"111","status":"ok","data":"1.2.3.4"}\n')).toEqual({ text: "1.2.3.4", error: false });
        expect(formatAnswer('{"cmd":"0","status":"ok","data":[{"id":"0","help":"[ESP] (id) - help"},{"id":"100","help":"[ESP100] - SSID"}]}')).toEqual({
            text: "[ESP] (id) - help\n[ESP100] - SSID",
            error: false,
        });
        expect(formatAnswer('{"cmd":"420","status":"ok","data":[{"id":"chip id","value":"1234"},{"id":"SDK","value":"2.2"}]}')).toEqual({
            text: "chip id: 1234\nSDK: 2.2",
            error: false,
        });
        expect(formatAnswer('{"cmd":"111","status":"ok","data":{"ip":"1.2.3.4"}}')).toEqual({ text: '{\n  "ip": "1.2.3.4"\n}', error: false });
        expect(formatAnswer('{"cmd":"999","status":"error","data":"Invalid Command"}')).toEqual({ text: "Invalid Command", error: true });
        expect(formatAnswer("not json\n")).toEqual({ text: "not json", error: false });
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
