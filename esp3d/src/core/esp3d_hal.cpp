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

#include "../include/esp3d_config.h"

#include <ESP8266WiFi.h>

#include "esp3d_message.h"

uint32_t ESP3DHal::_analogRange = 255;
uint32_t ESP3DHal::_analogWriteFreq = 1000;

void ESP3DHal::pinMode(uint8_t pin, uint8_t mode) {
  if ((pin == 16) && (mode == INPUT_PULLUP)) {
    ::pinMode(pin, INPUT_PULLDOWN_16);
    return;
  }
  ::pinMode(pin, mode);
}

int ESP3DHal::analogRead(uint8_t pin) {
  (void)pin;
  return ::analogRead(A0);
}

const char* ESP3DHal::arduinoVersion() {
  static String version = "";

#ifdef ARDUINO_ESP8266_RELEASE
  version = ARDUINO_ESP8266_RELEASE;
#else
  version = ESP.getCoreVersion();
#endif  // ARDUINO_ESP8266_RELEASE
  return version.c_str();
}

bool ESP3DHal::analogWrite(uint8_t pin, uint value) {
  if (value > (_analogRange - 1)) {
    return false;
  }
  ::analogWrite(pin, value);
  return true;
}
void ESP3DHal::analogWriteFreq(uint32_t freq) {
  _analogWriteFreq = freq;
  ::analogWriteFreq(_analogWriteFreq);
}
void ESP3DHal::analogRange(uint32_t range) {
  _analogRange = range;
  uint8_t resolution = 0;
  switch (_analogRange) {
    case 8191:
      resolution = 13;
      break;
    case 1024:
      resolution = 10;
      break;
    case 2047:
      resolution = 11;
      break;
    case 4095:
      resolution = 12;
      break;
    default:
      resolution = 8;
      _analogRange = 255;
      break;
  }
  (void)resolution;
  ::analogWriteRange(_analogRange);
}

// Setup
// Largest firmware image an update can write: ESP8266 OTA puts the new
// image in the free sketch space, so it has to fit there, sector aligned.
size_t ESP3DHal::maxUpdateSize() {
  size_t freeSpace = ESP.getFreeSketchSpace();
  return freeSpace > 0x1000 ? (freeSpace - 0x1000) & 0xFFFFF000 : 0;
}

bool ESP3DHal::begin() {
  checkTWDT();
  // Clear all wifi state
  WiFi.persistent(false);
  WiFi.disconnect(true);
  WiFi.enableSTA(false);
  WiFi.enableAP(false);
  WiFi.mode(WIFI_OFF);
#if SD_DEVICE_CONNECTION == ESP_SHARED_SD
#if defined(ESP_SD_DETECT_PIN) && ESP_SD_DETECT_PIN != -1
  pinMode(ESP_SD_DETECT_PIN, INPUT);
#endif
#if defined(ESP_FLAG_SHARED_SD_PIN) && ESP_FLAG_SHARED_SD_PIN != -1
  pinMode(ESP_FLAG_SHARED_SD_PIN, OUTPUT);
  digitalWrite(ESP_FLAG_SHARED_SD_PIN, ESP_FLAG_SHARED_SD_IDLE_VALUE);
#endif  // ESP_FLAG_SHARED_SD_PIN
#endif  // SD_DEVICE_CONNECTION == ESP_SHARED_SD
  return true;
}

// End ESP3D
void ESP3DHal::end() {}

void ESP3DHal::checkTWDT() {
  // ESP32-C6 Seems not working with esp_task_wdt_reset()
  // I itinitally though it was wrong initialization of TWDT
  // doing esp_task_wdt_init() is not working
  // but esp_task_wdt_reconfigure() is  working
  // unfortunately it is still not working with esp_task_wdt_reset()
  // so because doing esp_task_wdt_reconfigure and not do not change the
  // behavior so I comment it for now as note Instead I use vTaskDelay(1) to
  // feed the WDT and seems ok delay(1) seems also ok
  /*
  */
}

// Watchdog feeder
void ESP3DHal::wdtFeed() {
  ESP.wdtFeed();
}

// wait function
void ESP3DHal::wait(uint32_t milliseconds) {
delay(milliseconds);
}

uint16_t ESP3DHal::getChipID() {
  return ESP.getChipId();
}

bool ESP3DHal::has_temperature_sensor() {
  return false;
}

float ESP3DHal::temperature() {
  return 0.0;

}

bool ESP3DHal::is_pin_usable(uint pin) {
  if ((pin <= 5) || ((pin >= 12) && (pin <= 16))) {
    return true;
  } else {
    return false;
  }
}
