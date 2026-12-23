/* Login: account row, account choice, wrong password, success, logout, no-auth firmware. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { espAuth, setSession } from "../../src/core/espauth";
import { button, byLabel, flush, h1, renderApp, route, settle } from "../helpers";

const password = () => byLabel("Password") as HTMLInputElement;

async function logIn(pw: string, account?: "Admin" | "User") {
    if (account) fireEvent.click(screen.getByRole("radio", { name: account }));
    password().value = pw;
    fireEvent.click(button(/Log in/));
    await flush();
}

describe("Login", () => {
    it("shows the session on the Security page", async () => {
        renderApp("security");
        const row = () => screen.getByText("Account").closest("a")!;
        expect(row().textContent).toContain("…");
        await flush();
        expect(row().textContent).toContain("Not logged in");
        expect(row().getAttribute("href")).toBe("#/login?back=security");
    });

    it("logs in as admin and goes back", async () => {
        renderApp("login?back=security");
        await flush();
        expect(h1()).toBe("Log in");
        expect(screen.getByRole("radio", { name: "Admin" }).getAttribute("aria-checked")).toBe("true");
        expect(password().placeholder).toBe("Password of admin");
        await logIn("admin");
        settle();
        expect(route()).toBe("security");
        expect(document.querySelector(".toast")!.textContent).toBe("Logged in as admin");
        expect(screen.getByText("Account").closest("a")!.textContent).toContain("admin");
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
        renderApp("login?back=main");
        await flush();
        fireEvent.click(screen.getByRole("radio", { name: "User" }));
        expect(screen.getByText(/not change settings/)).toBeTruthy();
        password().value = "user";
        fireEvent.keyDown(password(), { key: "Enter" });
        await flush();
        expect(document.querySelector(".toast")!.textContent).toBe("Logged in as user");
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
        renderApp("login?back=main");
        await flush();
        expect(h1()).toBe("Account");
        expect(screen.getByText("Logged in as admin")).toBeTruthy();
        expect(byLabel("Back").getAttribute("href")).toBe("#/main");
        fireEvent.click(button(/Log out/));
        await flush();
        expect(document.querySelector(".toast")!.textContent).toBe("Logged out");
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
