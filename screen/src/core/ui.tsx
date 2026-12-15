/* Shared building blocks (DESIGN.md §5). */
import { ComponentChildren } from "preact";
import { link, loginLink, ScreenComponent, ScreenProps } from "./app";
import { link as printerLink, LinkState } from "./link";
import { session } from "./espauth";
import { cls } from "./html";
import { Icon } from "./icons";

/** Header: back link (or ✕) + title + optional right-hand content. */
export function Header({
    title,
    back,
    close,
    children,
}: {
    title: string;
    back?: string;
    close?: boolean;
    children?: ComponentChildren;
}) {
    return (
        <div class="hdr">
            {back && (
                <a href={link(back)} class="icon-btn" aria-label={close ? "Cancel" : "Back"}>
                    <Icon name={close ? "close" : "back"} size={close ? 20 : 22} />
                </a>
            )}
            <h1>{title}</h1>
            {children}
        </div>
    );
}

/** On/off switch. size: "" (52x30), "sm" (48x28), "xs" (44x26). */
export function Toggle({
    on,
    onClick,
    label,
    size = "",
}: {
    on: boolean;
    onClick?: () => void;
    label: string;
    size?: "" | "sm" | "xs";
}) {
    return (
        <button class={cls("switch", size, on && "on")} role="switch" aria-checked={on} aria-label={label} onClick={onClick}>
            <span />
        </button>
    );
}

export interface SegItem<T extends string | number> {
    value: T;
    label: ComponentChildren;
}

/** Segmented control. */
export function Seg<T extends string | number>({
    items,
    value,
    onPick,
    class: extra,
    style,
}: {
    items: SegItem<T>[];
    value: T;
    onPick: (v: T) => void;
    class?: string;
    style?: string;
}) {
    return (
        <div class={cls("seg", extra)} role="radiogroup" style={style}>
            {items.map((it) => (
                <button
                    key={it.value}
                    class={cls(it.value === value && "on")}
                    role="radio"
                    aria-checked={it.value === value}
                    onClick={() => onPick(it.value)}
                >
                    {it.label}
                </button>
            ))}
        </div>
    );
}

/** Small stat cell: label over a mono value. */
export function Stat({ k, v, onBg, color }: { k: string; v: string; onBg?: boolean; color?: string }) {
    return (
        <div class={cls("stat", onBg && "on-bg")}>
            <span class="k">{k}</span>
            <span class="v" style={color && `color:${color}`}>
                {v}
            </span>
        </div>
    );
}

export function ProgressBar({ pct, color }: { pct: number; color: string }) {
    return (
        <div class="bar">
            <div style={`width:${Math.max(0, Math.min(100, pct))}%;background:${color}`} />
        </div>
    );
}

/** Page turner under a paged list: ‹ dots + "Page 1 of 3 · 14 items" ›. */
export function Pager({ page, pages, count, onTurn }: { page: number; pages: number; count: number; onTurn: (delta: number) => void }) {
    const btn = (d: number, label: string, enabled: boolean) => (
        <button
            aria-label={label}
            disabled={!enabled}
            onClick={() => onTurn(d)}
            style={`width:56px;height:52px;border-radius:16px;display:grid;place-items:center;${
                enabled && d > 0 ? "background:var(--text);color:var(--bg)" : "background:var(--surface-2);color:var(--muted)"
            }`}
        >
            <Icon name={d > 0 ? "chevronRight" : "back"} />
        </button>
    );
    return (
        <div style="display:flex;align-items:center;gap:12px">
            {btn(-1, "Previous page", page > 0)}
            <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px">
                <span style="display:flex;gap:6px">
                    {Array.from({ length: pages }, (_, i) => (
                        <span key={i} style={`width:${i === page ? 18 : 6}px;height:6px;border-radius:3px;background:${i === page ? "var(--text)" : "var(--disabled)"}`} />
                    ))}
                </span>
                <span class="cap">
                    Page {page + 1} of {pages} · {count} item{count === 1 ? "" : "s"}
                </span>
            </div>
            {btn(1, "Next page", page < pages - 1)}
        </div>
    );
}

/** Numbered step of a how-to card. */
export function Step({ n, children }: { n: number; children: ComponentChildren }) {
    return (
        <div style="display:flex;gap:12px;align-items:center">
            <span style="width:28px;height:28px;border-radius:9px;background:var(--blue-tint-2);color:var(--blue);font-size:13px;font-weight:700;display:grid;place-items:center;flex:none">
                {n}
            </span>
            <span style="font-size:14px;color:var(--text-2)">{children}</span>
        </div>
    );
}

/**
 * Connects to the printer at the user's request (Home's switch, Connect). If
 * the board then asks for a password, opens the login screen, which comes back
 * here once logged in.
 */
export function startPrinter() {
    const off = printerLink.onState(() => {
        const s = printerLink.state;
        if (s === "login") location.hash = loginLink(session.level === "admin" ? "admin" : "user");
        if (s === "login" || s === "online" || s === "off") off();
    });
    printerLink.start();
}

const LINK_TEXT: Record<Exclude<LinkState, "online">, string> = {
    off: "Offline mode: the printer is not connected",
    connecting: "Connecting to the printer…",
    offline: "Printer not connected, retrying",
    login: "Log in to use the printer",
    busy: "Another client is using the printer link",
};

/** Says why the printer cannot be used, if it cannot; nothing when online. */
export function LinkStatus() {
    const s = printerLink.state;
    if (s === "online") return null;
    return (
        <div class="card" role="region" aria-live="polite" aria-label="Printer link" style="flex-direction:row;align-items:center;gap:12px;padding:10px 14px">
            <Icon name={s === "login" ? "lock" : "printer"} size={20} style={`color:var(${s === "connecting" ? "--muted" : "--orange"})`} />
            <span style="flex:1;font-size:14px">{LINK_TEXT[s]}</span>
            {s === "off" && (
                <button class="text-btn" onClick={startPrinter}>
                    Connect
                </button>
            )}
            {s === "login" && (
                <a href={loginLink("user")} class="text-btn" style="display:grid;place-items:center">
                    Log in
                </a>
            )}
        </div>
    );
}

/**
 * Wraps a screen that only makes sense with the printer connected. Until it is,
 * shows why, with the way to fix it (Connect / Log in), and a way back.
 */
export function needsPrinter(Screen: ScreenComponent): ScreenComponent {
    return function PrinterScreen(props: ScreenProps) {
        if (printerLink.state === "online") return <Screen {...props} />;
        return (
            <div class="screen">
                <Header title="Printer not connected" back="main" />
                <LinkStatus />
                <div class="fill" style="display:grid;place-items:center;text-align:center;color:var(--muted);font-size:14px;padding:0 24px">
                    This page talks to the printer. It opens once the printer is connected.
                </div>
            </div>
        );
    };
}

/** Card shown when a screen has nothing to show. */
export function Empty({ icon, title, children }: { icon?: Parameters<typeof Icon>[0]["name"]; title: string; children?: ComponentChildren }) {
    return (
        <div class="fill card empty">
            {icon && <Icon name={icon} size={40} />}
            <span class="empty-title">{title}</span>
            {children && <span style="font-size:14px;max-width:280px;line-height:1.45">{children}</span>}
        </div>
    );
}

/** The 3D-box placeholder used when a file has no slicer thumbnail. */
export function ModelPreview({ label }: { label: string }) {
    const s = { stroke: "#5B9BFF", "stroke-width": 1.5 };
    return (
        <svg viewBox="0 0 200 160" style="width:72%;height:80%" role="img" aria-label={label}>
            <path d="M20 130l80 24 80-24-80-24z" fill="#1E2530" stroke="#2C3440" stroke-width="1.5" />
            <path d="M60 118V58l40-14 40 14v60l-40 14z" fill="#2B3D5E" {...s} />
            <path d="M60 58l40 14 40-14M100 72v60" {...s} />
            <path d="M60 58l40-14 40 14-40 14z" fill="#3A5585" {...s} />
            <path d="M100 72l40-14v60l-40 14z" fill="#22324D" />
            <path d="M100 72l40-14v60l-40 14z" {...s} />
        </svg>
    );
}
