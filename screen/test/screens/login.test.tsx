/* Login: hub row, account choice, wrong password, success, logout, no-auth firmware. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { espAuth, setSession } from "../../src/core/espauth";
import { FakeSocket } from "../mocks";
import { button, byLabel, flush, h1, nav, printerSays, renderApp, route, settle } from "../helpers";

const password = () => byLabel("Password") as HTMLInputElement;

async function logIn(pw: string, account?: "Admin" | "User") {
    if (account) fireEvent.click(screen.getByRole("radio", { name: account }));
    password().value = pw;
    fireEvent.click(button(/Log in/));
    await flush();
}

describe("Login", () => {
    it("shows the session on the ESP3D settings hub", async () => {
        renderApp("esp");
        const row = () => screen.getByText("Login").closest("a")!;
        expect(row().textContent).toContain("…");
        await flush();
        expect(row().textContent).toContain("Not logged in");
        expect(row().getAttribute("href")).toBe("#/login?back=esp");
    });

    it("logs in as admin and goes back", async () => {
        renderApp("login?back=esp");
        await flush();
        expect(h1()).toBe("Log in");
        expect(screen.getByRole("radio", { name: "Admin" }).getAttribute("aria-checked")).toBe("true");
        expect(password().placeholder).toBe("Password of admin");
        await logIn("admin");
        settle();
        expect(route()).toBe("esp");
        expect(screen.getByRole("status").textContent).toBe("Logged in as admin");
        expect(screen.getByText("Login").closest("a")!.textContent).toContain("admin");
    });

    it("says when the password is wrong and clears it", async () => {
        renderApp("login");
        await flush();
        await logIn("user");
        expect(screen.getByRole("alert").textContent).toBe("Wrong password");
        expect(password().value).toBe("");
        expect(route()).toBe("login");
    });

    it("logs in as user, also with Enter", async () => {
        renderApp("login?back=esp");
        await flush();
        fireEvent.click(screen.getByRole("radio", { name: "User" }));
        expect(screen.getByText(/not update or change settings/)).toBeTruthy();
        password().value = "user";
        fireEvent.keyDown(password(), { key: "Enter" });
        await flush();
        expect(screen.getByRole("status").textContent).toBe("Logged in as user");
    });

    it("ignores an empty password", async () => {
        const login = vi.spyOn(espAuth, "login");
        renderApp("login");
        await flush();
        fireEvent.click(button(/Log in/));
        await flush();
        expect(login).not.toHaveBeenCalled();
    });

    it("preselects the account asked for", async () => {
        renderApp("login?as=user");
        await flush();
        expect(screen.getByRole("radio", { name: "User" }).getAttribute("aria-checked")).toBe("true");
    });

    it("shows who is logged in and logs out", async () => {
        setSession(await espAuth.login("admin", "admin"));
        renderApp("login?back=esp");
        await flush();
        expect(h1()).toBe("Account");
        expect(screen.getByText("Logged in as admin")).toBeTruthy();
        expect(byLabel("Back").getAttribute("href")).toBe("#/esp");
        fireEvent.click(button(/Log out/));
        await flush();
        expect(screen.getByRole("status").textContent).toBe("Logged out");
        expect(h1()).toBe("Log in");
    });

    it("explains a firmware without authentication", async () => {
        vi.spyOn(espAuth, "check").mockResolvedValue({ level: "admin", required: false });
        renderApp("login");
        await flush();
        expect(screen.getByText("No login needed")).toBeTruthy();
        expect(screen.queryByLabelText("Password")).toBeNull();
    });

    it("shows a board that does not answer", async () => {
        vi.spyOn(espAuth, "login").mockRejectedValue(new Error("The board answered 500"));
        renderApp("login");
        await flush();
        await logIn("admin");
        expect(screen.getByRole("alert").textContent).toBe("The board answered 500");
    });
});

describe("Connecting a printer that needs a login", () => {
    const AUTH_WELCOME = "Welcome to ESP3D V3.0.0, please enter a command with credentials.";

    async function connectFromHome() {
        renderApp("main", { offline: true });
        fireEvent.click(screen.getByRole("switch", { name: "Printer connection" }));
        await flush();
        printerSays(AUTH_WELCOME);
        settle();
    }

    it("opens the login screen, then connects and comes back to Home", async () => {
        await connectFromHome();
        expect(route()).toBe("login");
        await flush();
        expect(h1()).toBe("Log in");
        expect(screen.getByRole("radio", { name: "User" }).getAttribute("aria-checked")).toBe("true");
        expect(screen.getByRole("note").textContent).toContain("printer connection needs your password");
        await logIn("user");
        settle();
        expect(FakeSocket.last().sent).toEqual(["[ESP500] pwd=user\n"]);
        printerSays("user");
        expect(route()).toBe("main");
        expect(h1()).toBe("Ready to print");
    });

    it("asks for the password even with the board session open", async () => {
        setSession(await espAuth.login("admin", "admin"));
        await connectFromHome();
        await flush();
        expect(h1()).toBe("Log in");
        expect(screen.getByRole("radio", { name: "Admin" }).getAttribute("aria-checked")).toBe("true");
        expect(password()).toBeTruthy();
    });

    it("does not open it when the printer connects without one", async () => {
        renderApp("main", { offline: true });
        fireEvent.click(screen.getByRole("switch", { name: "Printer connection" }));
        await flush();
        printerSays("Welcome to ESP3D V3.0.0.");
        expect(route()).toBe("main");
    });

    it("does not open it again for a later login prompt", async () => {
        await connectFromHome();
        nav("main");
        printerSays("session expired");
        settle();
        expect(route()).toBe("main");
    });
});
