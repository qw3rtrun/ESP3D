/* ESP firmware update client: the mock, and the HTTP request. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpEspFirmware } from "../src/core/espfw";
import { MockEspFirmware } from "./mocks";

/** Minimal XMLHttpRequest stand-in: records the request and answers at once. */
function fakeXhr(status: number, body: string) {
    const sent: { url: string; form: FormData | null } = { url: "", form: null };
    class FakeXhr {
        status = status;
        responseText = body;
        upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
        onload?: () => void;
        onerror?: () => void;
        open(_method: string, url: string) {
            sent.url = url;
        }
        send(form: FormData) {
            sent.form = form;
            this.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 4 });
            if (status === 0) this.onerror?.();
            else this.onload?.();
        }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    return sent;
}

const bin = () => new File(["\xe9firmware"], "esp3d.bin");

describe("mock firmware update", () => {
    it("sends in ten steps and answers ok", async () => {
        const seen: number[] = [];
        const done = new MockEspFirmware().update(bin(), (p) => seen.push(p));
        await vi.advanceTimersByTimeAsync(3000);
        expect(await done).toBe("ok");
        expect(seen).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    });

    it("fails on an empty file", async () => {
        const done = new MockEspFirmware().update(new File([], "empty.bin"), () => {});
        await vi.advanceTimersByTimeAsync(3000);
        expect(await done).toBe("error");
    });
});

describe("HTTP firmware update", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("posts the file to /updatefw with its size first", async () => {
        const sent = fakeXhr(200, '{"status":"ok"}');
        const seen: number[] = [];
        expect(await new HttpEspFirmware().update(bin(), (p) => seen.push(p))).toBe("ok");
        expect(sent.url).toBe("/updatefw");
        expect(seen).toEqual([75]);
        const form = sent.form!;
        expect([...form.keys()]).toEqual(["path", "/esp3d.binS", "myfiles"]);
        expect(form.get("path")).toBe("/");
        expect(form.get("/esp3d.binS")).toBe(String(bin().size));
        expect((form.get("myfiles") as File).name).toBe("/esp3d.bin");
    });

    it("passes the firmware's status through", async () => {
        fakeXhr(200, '{"status":"error"}');
        expect(await new HttpEspFirmware().update(bin(), () => {})).toBe("error");
    });

    it("explains a 401, other HTTP errors, bad answers and no answer", async () => {
        fakeXhr(401, "Wrong authentication!");
        await expect(new HttpEspFirmware().update(bin(), () => {})).rejects.toThrow("Log in to do this");
        fakeXhr(500, "");
        await expect(new HttpEspFirmware().update(bin(), () => {})).rejects.toThrow("Upload failed (500)");
        fakeXhr(200, "<html>");
        await expect(new HttpEspFirmware().update(bin(), () => {})).rejects.toThrow("Upload failed: bad answer");
        fakeXhr(0, "");
        await expect(new HttpEspFirmware().update(bin(), () => {})).rejects.toThrow("Upload failed: no answer");
    });
});
