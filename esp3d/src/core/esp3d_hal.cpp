/*
  hal.cpp - ESP3D hal class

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

#include <ESP8266WiFi.h>

#include "../include/esp3d_config.h"

const char* ESP3DHal::arduinoVersion() {
  static String version = "";
#ifdef ARDUINO_ESP8266_RELEASE
  version = ARDUINO_ESP8266_RELEASE;
#else
  version = ESP.getCoreVersion();
#endif  // ARDUINO_ESP8266_RELEASE
  return version.c_str();
}

// ESP8266 OTA puts the new image in the free sketch space, so it has to fit
// there, sector aligned.
size_t ESP3DHal::maxUpdateSize() {
  size_t freeSpace = ESP.getFreeSketchSpace();
  size_t size = freeSpace > 0x1000 ? (freeSpace - 0x1000) & 0xFFFFF000 : 0;
  // 0 when an image the size of this one does not fit (512 KB flash):
  // [ESP800] then says WebUpdate: Disabled
  return size >= ESP.getSketchSize() ? size : 0;
}

bool ESP3DHal::begin() {
  // Clear all wifi state
  WiFi.persistent(false);
  WiFi.disconnect(true);
  WiFi.enableSTA(false);
  WiFi.enableAP(false);
  WiFi.mode(WIFI_OFF);
  return true;
}

void ESP3DHal::end() {}

void ESP3DHal::wait(uint32_t milliseconds) { delay(milliseconds); }

uint16_t ESP3DHal::getChipID() { return ESP.getChipId(); }
