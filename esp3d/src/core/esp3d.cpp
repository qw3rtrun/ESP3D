/*
    This file is part of ESP3D Firmware for 3D printer.

    ESP3D Firmware for 3D printer is free software: you can redistribute it
   and/or modify it under the terms of the GNU General Public License as
   published by the Free Software Foundation, either version 3 of the License,
   or (at your option) any later version.

    ESP3D Firmware for 3D printer is distributed in the hope that it will be
   useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this Firmware.  If not, see <http://www.gnu.org/licenses/>.

    This firmware is using the standard arduino IDE with module to support
   ESP8266/ESP32: https://github.com/esp8266/Arduino
    https://github.com/espressif/arduino-esp32

    Latest version of the code and documentation can be found here :
    https://github.com/luc-github/ESP3D

    Main author: luc lebosse

*/
#include "esp3d.h"

#include "../include/esp3d_config.h"
#include "../modules/authentication/authentication_service.h"
#include "../modules/bridge/uart_bridge.h"
#include "../modules/network/netconfig.h"
#include "../modules/serial/serial_service.h"
#include "esp3d_settings.h"

bool Esp3D::restart = false;

Esp3D::Esp3D() { _started = false; }

Esp3D::~Esp3D() { end(); }

bool Esp3D::begin() {
  ESP3DHal::begin();
  ESP3D_LOG_INIT_FN
  bool res = true;
  if (!ESP3DSettings::begin()) {
    esp3d_log("Need reset settings");
    reset();
    restart_now();
  }
  // passwords are needed before HTTP can take commands
  AuthenticationService::begin();
  // the UART is up before any client can connect
  if (!esp3d_serial_service.begin()) {
    esp3d_log_e("Error with serial service");
    res = false;
  }
  if (ESP3DSettings::readByte(ESP_BOOT_RADIO_STATE) == 1) {
    if (!NetConfig::begin()) {
      esp3d_log_e("Error setup network");
      res = false;
    }
  }
  esp3d_log("Esp3d Started");
  _started = true;
  return res;
}

void Esp3D::handle() {
  if (!_started) {
    return;
  }
  if (restart) {
    restart_now();
  }
  uart_bridge.handle();
  NetConfig::handle();
}

bool Esp3D::started() { return _started; }

bool Esp3D::end() {
  _started = false;
  NetConfig::end();
  esp3d_serial_service.end();
  AuthenticationService::end();
  return true;
}

// Reset ESP3D settings
bool Esp3D::reset() {
  if (!ESP3DSettings::reset()) {
    esp3d_log_e("Reset settings error");
    return false;
  }
  // the login takes the default passwords at once
  AuthenticationService::update();
  return true;
}

void Esp3D::restart_esp(bool need_restart) { restart = need_restart; }

void Esp3D::restart_now() {
  esp3d_log("Restarting");
  esp3d_serial_service.end();
  ESP.restart();
  while (1) {
    delay(1);
  }
}
