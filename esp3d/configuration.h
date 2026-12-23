/*
  configuration.h - ESP3D minimal (UART bridge) configuration

  Copyright (c) 2014 Luc Lebosse. All rights reserved.

  This code is free software; you can redistribute it and/or
  modify it under the terms of the GNU Lesser General Public
  License as published by the Free Software Foundation; either
  version 2.1 of the License, or (at your option) any later version.

  This code is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
  Lesser General Public License for more details.

  You should have received a copy of the GNU Lesser General Public
  License along with This code; if not, write to the Free Software
  Foundation, Inc., 51 Franklin St, Fifth Floor, Boston, MA  02110-1301  USA
*/
#ifndef _CONFIGURATION_H
#define _CONFIGURATION_H

/* Station to join on first boot (otherwise the board starts as an AP)
 */
// #define STATION_WIFI_SSID "*********"
// #define STATION_WIFI_PASSWORD "*********"

/* UART receive buffer size
 */
#define SERIAL_RX_BUFFER_SIZE 512

/* Web app served at / (built in screen/apps/<app>, header in modules/http/screens)
 * SCREEN_GENERIC: any device on the UART (terminal and board settings)
 * SCREEN_MARLIN: Marlin 3D printer (the generic app plus printer screens)
 */
#ifndef ESP_SCREEN
#define ESP_SCREEN SCREEN_GENERIC
#endif

/* Model description (mDNS TXT records, [ESP800])
 */
#define ESP_MODEL_NAME "ESP Board"
#define ESP_MODEL_NUMBER "ESP3D minimal"
#define ESP_MODEL_URL "https://www.espressif.com/en/products/devkits"
#define ESP_MANUFACTURER_NAME "Espressif Systems"
#define ESP_MANUFACTURER_URL "https://www.espressif.com"

/* Allow cross-origin requests to the HTTP API (handy for web app dev)
 */
// #define ESP_ACCESS_CONTROL_ALLOW_ORIGIN

/* Debug log
 * LOG_OUTPUT_SERIAL0 (shares the bridge UART), LOG_OUTPUT_SERIAL1 (TX on GPIO2)
 * Levels: LOG_LEVEL_NONE, LOG_LEVEL_ERROR, LOG_LEVEL_DEBUG, LOG_LEVEL_VERBOSE
 */
// #define ESP_LOG_FEATURE LOG_OUTPUT_SERIAL1
// #define ESP3D_LOG_LEVEL LOG_LEVEL_DEBUG
#ifdef ESP_LOG_FEATURE
#define LOG_ESP3D_BAUDRATE 115200
#define LOG_ESP3D_OUTPUT_PORT 8000
#endif  // ESP_LOG_FEATURE

#endif  //_CONFIGURATION_H
