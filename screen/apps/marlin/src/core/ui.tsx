/*
 * The printer's building blocks on top of generic's (DESIGN.md §5): generic's
 * Header, Toggle, Seg, Stat, ProgressBar, Step and Empty, plus a pager, the
 * printer link's status and the guard of the pages that need the printer.
 */
import { ComponentChildren } from "preact";
import { ScreenComponent, ScreenProps } from "@generic/core/app";
import { Header } from "@generic/core/ui";
import { link as printerLink, LinkState } from "./link";
import { Icon, IconName } from "./icons";

export * from "@generic/core/ui";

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
                        <span
                            key={i}
                            style={`width:${i === page ? 18 : 6}px;height:6px;border-radius:3px;background:${i === page ? "var(--text)" : "var(--disabled)"}`}
                        />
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

/** Generic's empty state with the printer's icons. */
export function Empty({ icon, title, children }: { icon?: IconName; title: string; children?: ComponentChildren }) {
    return (
        <div class="fill card empty">
            {icon && <Icon name={icon} size={40} />}
            <span class="empty-title">{title}</span>
            {children && <span style="font-size:14px;max-width:280px;line-height:1.45">{children}</span>}
        </div>
    );
}

/** Connects to the printer at the user's request (Home's switch, Connect). */
export function startPrinter() {
    printerLink.start();
}

const LINK_TEXT: Record<Exclude<LinkState, "online">, string> = {
    off: "Offline mode: the printer is not connected",
    connecting: "Connecting to the printer…",
    offline: "Printer not connected, retrying",
    busy: "Another client has the printer's UART",
};

/** Says why the printer cannot be used, if it cannot; nothing when online. */
export function LinkStatus() {
    const s = printerLink.state;
    if (s === "online") return null;
    return (
        <div class="card" role="region" aria-live="polite" aria-label="Printer link" style="flex-direction:row;align-items:center;gap:12px;padding:10px 14px">
            <Icon name="printer" size={20} style={`color:var(${s === "connecting" ? "--muted" : "--orange"})`} />
            <span class="col" style="flex:1;gap:2px">
                <span style="font-size:14px">{LINK_TEXT[s]}</span>
                {(s === "busy" || s === "offline") && printerLink.reason && <span class="micro">{printerLink.reason}</span>}
            </span>
            {s === "off" && (
                <button class="text-btn" onClick={startPrinter}>
                    Connect
                </button>
            )}
        </div>
    );
}

/**
 * Wraps a screen that only makes sense with the printer connected. Until it is,
 * shows why, with the way to fix it (Connect), and a way back.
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
