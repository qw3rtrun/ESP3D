/* ESP login client: the HTTP requests and answers, the mock, labels. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError, HttpEspAuth, sessionLabel } from "../src/core/espauth";
import { MockEspAuth } from "./mocks";

/** Answers each fetch with the next [status, body]; records the URLs. */
function stubFetch(...answers: Array<[number, object]>) {
    const fn = vi.fn(async (_url: string) => {
        const [status, body] = answers.shift()!;
        return new Response(JSON.stringify(body), { status });
    });
    vi.stubGlobal("fetch", fn);
    return () => fn.mock.calls.map((c) => String(c[0]));
}

describe("HTTP login", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("checks the session", async () => {
        const urls = stubFetch(
            [401, { status: "Wrong authentication!", authentication_lvl: "guest" }],
            [200, { status: "Identified", authentication_lvl: "user" }],
            [200, { status: "ok", authentication_lvl: "admin" }]
        );
        const auth = new HttpEspAuth();
        expect(await auth.check()).toEqual({ level: "guest", required: true });
        expect(await auth.check()).toEqual({ level: "user", required: true });
        // Firmware without AUTHENTICATION_FEATURE.
        expect(await auth.check()).toEqual({ level: "admin", required: false });
        expect(urls()).toEqual(["/login", "/login", "/login"]);
    });

    it("logs in with the account's name, and takes the level from it", async () => {
        // The answer still carries the level from before the login.
        const urls = stubFetch([200, { status: "ok", authentication_lvl: "guest" }]);
        expect(await new HttpEspAuth().login("admin", "p&ss word")).toEqual({ level: "admin", required: true });
        expect(urls()).toEqual(["/login?USER=admin&PASSWORD=p%26ss+word&SUBMIT=yes"]);
    });

    it("rejects a wrong password", async () => {
        stubFetch([401, { status: "Wrong authentication!", authentication_lvl: "guest" }]);
        const err = await new HttpEspAuth().login("user", "nope").catch((e) => e);
        expect(err).toBeInstanceOf(AuthError);
        expect(err.message).toBe("Wrong password");
    });

    it("logs out, which the firmware answers with 401", async () => {
        const urls = stubFetch([401, { status: "disconnected", authentication_lvl: "guest" }]);
        expect(await new HttpEspAuth().logout()).toEqual({ level: "guest", required: true });
        expect(urls()).toEqual(["/login?DISCONNECT=YES"]);
    });

    it("fails on other HTTP errors", async () => {
        stubFetch([500, {}]);
        await expect(new HttpEspAuth().check()).rejects.toThrow("The board answered 500");
    });
});

describe("mock login", () => {
    it("uses ESP3D's default passwords", async () => {
        const auth = new MockEspAuth();
        expect(await auth.check()).toEqual({ level: "guest", required: true });
        await expect(auth.login("admin", "user")).rejects.toThrow("Wrong password");
        expect(await auth.login("admin", "admin")).toEqual({ level: "admin", required: true });
        expect(await auth.login("user", "user")).toEqual({ level: "user", required: true });
        expect(await auth.logout()).toEqual({ level: "guest", required: true });
    });
});

it("labels the session", () => {
    expect(sessionLabel({ level: null, required: null })).toBe("…");
    expect(sessionLabel({ level: "guest", required: true })).toBe("Not logged in");
    expect(sessionLabel({ level: "admin", required: true })).toBe("admin");
    expect(sessionLabel({ level: "admin", required: false })).toBe("No login needed");
});
