/*
 * The marlin app: the printer's pages (DESIGN.md §7) and, under ESP3D
 * (route "esp"), generic's board pages as they are. Generic's raw serial
 * terminal is left out: the UART belongs to the printer link here, and the
 * G-code console takes its place.
 */
import { currentRoute, go, ScreenComponent } from "@generic/core/app";
import { boardHub, TILES } from "@generic/screens/main";
import { EspTermScreen } from "@generic/screens/espterm";
import { EspUpdateScreen } from "@generic/screens/espupdate";
import { LoginScreen } from "@generic/screens/login";
import { PortsScreen } from "@generic/screens/ports";
import { RestartScreen } from "@generic/screens/restart";
import { SecurityScreen } from "@generic/screens/security";
import { StatusScreen } from "@generic/screens/status";
import { UartScreen } from "@generic/screens/uart";
import { WifiScreen } from "@generic/screens/wifi";
import { Printer } from "./core/printer";
import { needsPrinter } from "./core/ui";
import { ConfirmScreen } from "./screens/confirm";
import { ConsoleScreen } from "./screens/console";
import { EepromScreen } from "./screens/eeprom";
import { EndstopsScreen } from "./screens/endstops";
import { FilamentScreen } from "./screens/filament";
import { FilesScreen } from "./screens/files";
import { FinishedScreen } from "./screens/finished";
import { KeypadScreen } from "./screens/keypad";
import { LevelingScreen } from "./screens/leveling";
import { MainScreen } from "./screens/main";
import { MotionScreen } from "./screens/motion";
import { PreheatScreen } from "./screens/preheat";
import { PrintingScreen } from "./screens/printing";
import { RecoveryScreen } from "./screens/recovery";
import { ToolsScreen } from "./screens/tools";
import { TuningScreen } from "./screens/tuning";

/** The board hub, back to Home; its pages come back to it. */
const EspScreen = boardHub({ route: "esp", back: "main", tiles: TILES.filter(([route]) => route !== "serial") });

/**
 * Online pages: about the printer, they open only while it is connected.
 * Offline pages: Home and the ESP3D board (generic's pages), always available.
 */
export const ONLINE_ROUTES: Record<string, ScreenComponent> = {
    preheat: PreheatScreen,
    keypad: KeypadScreen,
    eeprom: EepromScreen,
    motion: MotionScreen,
    filament: FilamentScreen,
    files: FilesScreen,
    confirm: ConfirmScreen,
    printing: PrintingScreen,
    tuning: TuningScreen,
    finished: FinishedScreen,
    recovery: RecoveryScreen,
    tools: ToolsScreen,
    leveling: LevelingScreen,
    endstops: EndstopsScreen,
    console: ConsoleScreen,
};

export const OFFLINE_ROUTES: Record<string, ScreenComponent> = {
    main: MainScreen,
    esp: EspScreen,
    uart: UartScreen,
    wifi: WifiScreen,
    ports: PortsScreen,
    security: SecurityScreen,
    espupdate: EspUpdateScreen,
    espterm: EspTermScreen,
    status: StatusScreen,
    login: LoginScreen,
    restart: RestartScreen,
};

/* Navigation map: design/ts35-mobile/DESIGN.md §7 */
export const routes: Record<string, ScreenComponent> = {
    ...OFFLINE_ROUTES,
    ...Object.fromEntries(Object.entries(ONLINE_ROUTES).map(([name, screen]) => [name, needsPrinter(screen)])),
};

export const HOME = "main";

/** When a print ends while its screens are open, show the result. */
export function watchJobEnd(printer: Printer): () => void {
    let hadJob = printer.job !== null;
    return printer.subscribe(() => {
        const hasJob = printer.job !== null;
        if (hadJob && !hasJob && ["printing", "tuning"].includes(currentRoute().name)) go("finished");
        hadJob = hasJob;
    });
}
