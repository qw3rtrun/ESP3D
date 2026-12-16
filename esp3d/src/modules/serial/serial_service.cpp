/*
  serial_service.cpp - UART of the bridge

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

#include "serial_service.h"

#include "../../core/esp3d_settings.h"
#include "../../include/esp3d_config.h"

ESP3DSerialService esp3d_serial_service;

bool ESP3DSerialService::begin() {
  end();
  _baudRate = ESP3DSettings::readUint32(ESP_BAUD_RATE);
  if (!ESP3DSettings::isValidIntegerSetting(_baudRate, ESP_BAUD_RATE)) {
    _baudRate = ESP3DSettings::getDefaultIntegerSetting(ESP_BAUD_RATE);
  }
  _framing = ESP3DSettings::readByte(ESP_SERIAL_CONFIG);
  if (!ESP3DSettings::isValidByteSetting(_framing, ESP_SERIAL_CONFIG)) {
    _framing = ESP3DSettings::getDefaultByteSetting(ESP_SERIAL_CONFIG);
  }
  _pins = ESP3DSettings::readByte(ESP_SERIAL_PINS);
  if (!ESP3DSettings::isValidByteSetting(_pins, ESP_SERIAL_PINS)) {
    _pins = ESP3DSettings::getDefaultByteSetting(ESP_SERIAL_PINS);
  }
  Serial.setRxBufferSize(SERIAL_RX_BUFFER_SIZE);
  // TX on GPIO2 is chosen at begin(), the swap to GPIO15/13 after it
  Serial.begin(_baudRate, (SerialConfig)_framing, SERIAL_FULL,
               _pins == ESP_SERIAL_PINS_TX2 ? 2 : 1);
  if (_pins == ESP_SERIAL_PINS_SWAPPED) {
    Serial.swap();
  }
  esp3d_log("UART %d %s %s", _baudRate,
            ESP3DSettings::serialFramingLabel(_framing), pinsLabel());
  _started = true;
  return true;
}

void ESP3DSerialService::end() {
  if (!_started) {
    return;
  }
  Serial.flush();
  Serial.end();
  _started = false;
}

bool ESP3DSerialService::applySettings() { return begin(); }

const char* ESP3DSerialService::pinsLabel() {
  switch (_pins) {
    case ESP_SERIAL_PINS_SWAPPED:
      return "TX GPIO15 / RX GPIO13";
    case ESP_SERIAL_PINS_TX2:
      return "TX GPIO2 / RX GPIO3";
    default:
      return "TX GPIO1 / RX GPIO3";
  }
}

int ESP3DSerialService::available() {
  return _started ? Serial.available() : 0;
}

size_t ESP3DSerialService::read(uint8_t* buffer, size_t size) {
  return _started ? Serial.read(buffer, size) : 0;
}

size_t ESP3DSerialService::write(const uint8_t* buffer, size_t size) {
  return _started ? Serial.write(buffer, size) : 0;
}

void ESP3DSerialService::flush() {
  if (_started) {
    Serial.flush();
  }
}
