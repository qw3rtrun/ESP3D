/*
 * Print: the files of the printer's SD card (M20 L), read when the page opens
 * and again on Refresh; a folder opens in place, a file goes to Start print.
 */
import { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { go, link } from "@generic/core/app";
import { fileSize } from "@generic/core/html";
import { Icon } from "../core/icons";
import { FileEntry, printer } from "../core/printer";
import { Empty, Pager } from "../core/ui";

const PER_PAGE = 6;

function Thumb({ bg, color, children }: { bg: string; color: string; children: ComponentChildren }) {
    return (
        <span class="file-thumb" style={`width:52px;height:52px;border-radius:14px;background:${bg};color:${color};display:grid;place-items:center;flex:none`}>
            {children}
        </span>
    );
}

function Row({ f, onOpen }: { f: FileEntry; onOpen: () => void }) {
    const folder = f.type === "folder";
    const last = !folder && f.path === printer.lastPrinted;
    return (
        <button class={`file-row${last ? " last" : ""}`} onClick={onOpen}>
            {folder ? (
                <Thumb bg="var(--orange-tint-2)" color="var(--orange)">
                    <Icon name="folder" size={24} />
                </Thumb>
            ) : (
                <Thumb bg="var(--surface-3)" color="var(--blue)">
                    <Icon name="box" size={26} />
                </Thumb>
            )}
            <span class="col" style="flex:1;gap:3px">
                <span class="ellipsis" style="font-size:15px;font-weight:600">
                    {f.name}
                </span>
                <span class="cap ellipsis">{folder ? `Folder · ${f.children?.length ?? 0} files` : fileSize(f.size ?? 0)}</span>
            </span>
            {folder && <Icon name="chevronRight" size={18} style="color:var(--muted)" />}
            {last && <Icon name="play" size={18} style="color:var(--red)" />}
        </button>
    );
}

export function FilesScreen() {
    const [path, setPath] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const touchX = useRef<number | null>(null);

    useEffect(() => printer.listFiles(), []);

    let items = printer.files ?? [];
    for (const name of path) items = items.find((f) => f.type === "folder" && f.name === name)?.children ?? [];
    const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
    const p = Math.min(page, pages - 1);
    const turn = (d: number) => setPage(Math.max(0, Math.min(pages - 1, p + d)));
    const open = (f: FileEntry) => {
        if (f.type === "folder") {
            setPath([...path, f.name]);
            setPage(0);
        } else {
            printer.selectedFile = f;
            go("confirm");
        }
    };

    let list;
    if (printer.sdInserted === false) {
        list = (
            <Empty icon="sdCard" title="No SD card">
                Insert a card in the printer to see its files
            </Empty>
        );
    } else if (printer.files === null) {
        list = <Empty icon="sdCard" title="Reading the SD card…" />;
    } else if (!items.length) {
        list = <Empty title={path.length ? "This folder is empty" : "No files on the SD card"} />;
    } else {
        const rows = items.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
        list = (
            <div class="fill" style={`display:grid;grid-template-rows:repeat(${PER_PAGE},minmax(0,1fr));gap:8px`}>
                {rows.map((f) => (
                    <Row key={f.path} f={f} onOpen={() => open(f)} />
                ))}
            </div>
        );
    }

    return (
        <div
            class="screen"
            onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
                if (touchX.current === null) return;
                const dx = e.changedTouches[0].clientX - touchX.current;
                touchX.current = null;
                if (Math.abs(dx) > 60) turn(dx < 0 ? 1 : -1);
            }}
        >
            <div class="hdr">
                {path.length ? (
                    <button
                        class="icon-btn"
                        aria-label="Up one folder"
                        onClick={() => {
                            setPath(path.slice(0, -1));
                            setPage(0);
                        }}
                    >
                        <Icon name="back" />
                    </button>
                ) : (
                    <a href={link("main")} class="icon-btn" aria-label="Back">
                        <Icon name="back" />
                    </a>
                )}
                <h1>{path.length ? path[path.length - 1] : "Print"}</h1>
                <button class="icon-btn" aria-label="Refresh" onClick={() => printer.listFiles()}>
                    <Icon name="refresh" size={20} />
                </button>
                {printer.machine.recovery !== false && (
                    <a href={link("recovery", { back: "files" })} class="icon-btn" aria-label="Power-loss recovery">
                        <Icon name="history" size={20} />
                    </a>
                )}
            </div>

            {list}

            <Pager page={p} pages={pages} count={items.length} onTurn={turn} />
        </div>
    );
}
