import { ScreenComponent } from "./core/app";
import { EspTermScreen } from "./screens/espterm";
import { EspUpdateScreen } from "./screens/espupdate";
import { LoginScreen } from "./screens/login";
import { MainScreen } from "./screens/main";
import { PortsScreen } from "./screens/ports";
import { RestartScreen } from "./screens/restart";
import { SecurityScreen } from "./screens/security";
import { SerialScreen } from "./screens/serial";
import { StatusScreen } from "./screens/status";
import { UartScreen } from "./screens/uart";
import { WifiScreen } from "./screens/wifi";

export const routes: Record<string, ScreenComponent> = {
    main: MainScreen,
    serial: SerialScreen,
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

export const HOME = "main";
