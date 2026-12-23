/*
  esp3d_defines.h - ESP3D defines file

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

#ifndef _DEFINES_ESP3D_H
#define _DEFINES_ESP3D_H

typedef uint ESP3DSettingIndex;

// Settings: position in EEPROM. The layout is new in ESP3D minimal: settings
// of an older firmware fail the version check and are reset.
#define ESP_SETTINGS_VERSION 0     // 8 bytes = string 7+1
#define ESP_RADIO_MODE 8           // 1 byte = flag
#define ESP_BOOT_RADIO_STATE 9     // 1 byte = flag
#define ESP_STA_FALLBACK_MODE 10   // 1 byte = flag
#define ESP_STA_FALLBACK_RETRY 11  // 1 byte = flag
#define ESP_STA_IP_MODE 12         // 1 byte = flag
#define ESP_AP_CHANNEL 13          // 1 byte = flag
#define ESP_HTTP_ON 14             // 1 byte = flag
#define ESP_TELNET_ON 15           // 1 byte = flag
#define ESP_WEBSOCKET_ON 16        // 1 byte = flag
#define ESP_SESSION_TIMEOUT 17     // 1 byte = minutes
#define ESP_SETUP 18               // 1 byte = flag
#define ESP_SERIAL_CONFIG 19       // 1 byte = SerialConfig (8N1, ...)
#define ESP_SERIAL_PINS 20         // 1 byte = ESP_SERIAL_PINS_*
// 21-23 free
#define ESP_BAUD_RATE 24          // 4 bytes = int
#define ESP_HTTP_PORT 28          // 4 bytes = int
#define ESP_TELNET_PORT 32        // 4 bytes = int
#define ESP_WEBSOCKET_PORT 36     // 4 bytes = int
#define ESP_STA_IP_VALUE 40       // 4 bytes = IP
#define ESP_STA_MASK_VALUE 44     // 4 bytes = IP
#define ESP_STA_GATEWAY_VALUE 48  // 4 bytes = IP
#define ESP_STA_DNS_VALUE 52      // 4 bytes = IP
#define ESP_AP_IP_VALUE 56        // 4 bytes = IP
#define ESP_HOSTNAME 60           // 33 bytes = string 32+1
#define ESP_STA_SSID 93           // 33 bytes = string 32+1
#define ESP_STA_PASSWORD 126      // 65 bytes = string 64+1
#define ESP_AP_SSID 191           // 33 bytes = string 32+1
#define ESP_AP_PASSWORD 224       // 65 bytes = string 64+1
#define ESP_ADMIN_PWD 289         // 21 bytes = string 20+1
#define ESP_USER_PWD 310          // 21 bytes = string 20+1
#define ESP_SETTINGS_END 331

// Hidden password
#define HIDDEN_PASSWORD "********"

// Debug
#define LOG_OUTPUT_SERIAL0 1
#define LOG_OUTPUT_SERIAL1 2  // TX only, GPIO2

#define LOG_LEVEL_NONE 0
#define LOG_LEVEL_ERROR 1
#define LOG_LEVEL_DEBUG 2
#define LOG_LEVEL_VERBOSE 3

// UART pins (ESP_SERIAL_PINS)
#define ESP_SERIAL_PINS_DEFAULT 0  // TX GPIO1, RX GPIO3
#define ESP_SERIAL_PINS_SWAPPED 1  // TX GPIO15, RX GPIO13 (Serial.swap())
#define ESP_SERIAL_PINS_TX2 2      // TX GPIO2, RX GPIO3

// Web app served at / (ESP_SCREEN): one header per app in modules/http/screens
#define SCREEN_GENERIC 1  // any device on the UART
#define SCREEN_MARLIN 2   // Marlin 3D printer

// IP mode
#define DHCP_MODE 1
#define STATIC_IP_MODE 0

// Network Mode
#define ESP_NO_NETWORK 0
#define ESP_WIFI_STA 1
#define ESP_WIFI_AP 2
#define ESP_AP_SETUP 5

// Errors code
#define ESP_ERROR_AUTHENTICATION 1
#define ESP_ERROR_UPLOAD 4
#define ESP_ERROR_NOT_ENOUGH_SPACE 5
#define ESP_ERROR_UPLOAD_CANCELLED 6
#define ESP_ERROR_START_UPLOAD 12
#define ESP_ERROR_SIZE 13
#define ESP_ERROR_UPDATE 14

#endif  //_DEFINES_ESP3D_H
