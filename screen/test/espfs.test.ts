/* ESP flash filesystem: path helpers, the mock, and the HTTP client's requests. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { EspListing, formatBytes, HttpEspFs, joinPath, parentPath, sortFiles } from "../src/core/espfs";
import { MockEspFs } from "./mocks";

describe("helpers", () => {
    it("joins and splits paths", () => {
        expect(joinPath("/", "www")).toBe("/www");
        expect(joinPath("/www", "a.txt")).toBe("/www/a.txt");
        expect(joinPath("/www/", "a.txt")).toBe("/www/a.txt");
        expect(joinPath("/www", "")).toBe("/www/");
        expect(parentPath("/www/img")).toBe("/www");
        expect(parentPath("/www/")).toBe("/");
        expect(parentPath("/www")).toBe("/");
        expect(parentPath("/")).toBe("/");
    });

    it("formats bytes like the firmware", () => {
        expect(formatBytes(64)).toBe("64 B");
        expect(formatBytes(1150)).toBe("1.12 KB");
        expect(formatBytes(1_441_792)).toBe("1.38 MB");
        expect(formatBytes(4 * 1024 ** 3)).toBe("4.00 GB");
    });

    it("sorts folders first, then by name ignoring case", () => {
        const names = sortFiles([
            { name: "b.txt", size: "1 B" },
            { name: "Zeta", size: "-1" },
            { name: "A.txt", size: "1 B" },
            { name: "alpha", size: "-1" },
        ]).map((f) => f.name);
        expect(names).toEqual(["alpha", "Zeta", "A.txt", "b.txt"]);
    });
});

describe("mock filesystem", () => {
    const names = (l: EspListing) => l.files.map((f) => f.name).sort();

    it("lists a folder with usage", async () => {
        const fs = new MockEspFs();
        const l = await fs.list("/");
        expect(l.path).toBe("/");
        expect(l.status).toBe("ok");
        expect(names(l)).toEqual(["favicon.ico", "index.html.gz", "macros", "preferences.json", "www"]);
        expect(l.files.find((f) => f.name === "macros")!.size).toBe("-1");
        expect(l.total).toBe("1.38 MB");
        expect(l.used).toBe("128.93 KB");
        expect(l.occupation).toBe("9");
        expect((await fs.list("/macros")).path).toBe("/macros/");
    });

    it("reports a missing folder", async () => {
        const l = await new MockEspFs().list("/nope");
        expect(l.status).toBe("/nope/ does not exists!");
        expect(l.files).toEqual([]);
    });

    it("creates and deletes folders and files", async () => {
        const fs = new MockEspFs();
        expect((await fs.mkdir("/", "parts")).status).toBe("parts created");
        expect((await fs.mkdir("/", "parts")).status).toBe("parts already exists!");
        expect((await fs.mkdir("/nope", "x")).status).toBe("/nope/ does not exists!");
        expect((await fs.remove("/", "parts", true)).status).toBe("parts deleted");
        expect((await fs.remove("/www", "logo.png", false)).status).toBe("logo.png deleted");
        expect((await fs.remove("/", "macros", false)).status).toBe("macros does not exists!");
        expect(names(await fs.list("/"))).not.toContain("parts");
    });

    it("uploads in steps, and refuses what does not fit", async () => {
        const fs = new MockEspFs();
        const seen: number[] = [];
        const done = fs.upload("/www", [new File(["hello"], "a.txt")], (p) => seen.push(p));
        await vi.advanceTimersByTimeAsync(1000);
        const l = await done;
        expect(seen).toEqual([25, 50, 75, 100]);
        expect(l.status).toBe("ok");
        expect(l.files.find((f) => f.name === "a.txt")!.size).toBe("5 B");

        const big = new File(["x"], "big.bin");
        Object.defineProperty(big, "size", { value: 2_000_000 });
        const refused = fs.upload("/", [big], () => {});
        await vi.advanceTimersByTimeAsync(1000);
        expect((await refused).status).toBe("Upload failed");
    });
});

describe("HTTP client", () => {
    const listing: EspListing = { files: [], path: "/", occupation: "0", status: "ok", total: "1 MB", used: "0 B" };
    const stubFetch = (status = 200) => {
        const fn = vi.fn(async (_url: string) => new Response(JSON.stringify(listing), { status }));
        vi.stubGlobal("fetch", fn);
        return () => fn.mock.calls.map((c) => decodeURIComponent(String(c[0])));
    };
    afterEach(() => vi.unstubAllGlobals());

    it("sends the actions the firmware expects", async () => {
        const urls = stubFetch();
        const fs = new HttpEspFs();
        await fs.list("/www");
        await fs.remove("/www", "a.txt", false);
        await fs.remove("/", "www", true);
        await fs.mkdir("/", "parts");
        expect(urls()).toEqual([
            "/files?action=list&filename=all&path=/www",
            "/files?action=delete&filename=a.txt&path=/www",
            "/files?action=deletedir&filename=www&path=/",
            "/files?action=createdir&filename=parts&path=/",
        ]);
    });

    it("fails on an HTTP error", async () => {
        stubFetch(401);
        await expect(new HttpEspFs().list("/")).rejects.toThrow("Log in to do this");
        stubFetch(500);
        await expect(new HttpEspFs().list("/")).rejects.toThrow("The board answered 500");
    });

    it("uploads as multipart form data with sizes first", async () => {
        let sent: FormData | null = null;
        class FakeXhr {
            status = 200;
            responseText = JSON.stringify(listing);
            upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
            onload?: () => void;
            method = "";
            url = "";
            open(method: string, url: string) {
                this.method = method;
                this.url = url;
            }
            send(form: FormData) {
                sent = form;
                this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
                this.onload?.();
            }
        }
        vi.stubGlobal("XMLHttpRequest", FakeXhr);
        const seen: number[] = [];
        const l = await new HttpEspFs().upload("/www", [new File(["hello"], "a.txt")], (p) => seen.push(p));
        expect(l).toEqual(listing);
        expect(seen).toEqual([25]);
        const form = sent as unknown as FormData;
        expect([...form.keys()]).toEqual(["path", "/www/a.txtS", "myfiles"]);
        expect(form.get("path")).toBe("/www");
        expect(form.get("/www/a.txtS")).toBe("5");
        expect((form.get("myfiles") as File).name).toBe("/www/a.txt");
    });
});
