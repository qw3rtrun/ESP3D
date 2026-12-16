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
#include "esp3d_settings.h"
#include "esp3d_commands.h"

#include "../modules/serial/serial_service.h"
#include "../modules/network/netconfig.h"
#include "esp3d_message.h"

bool Esp3D::restart = false;

// Contructor
Esp3D::Esp3D() { _started = false; }

// Destructor
Esp3D::~Esp3D() { end(); }

// Begin which setup everything
bool Esp3D::begin() {
  ESP3DHal::begin();
  ESP3D_LOG_INIT_FN
  bool res = true;
  esp3d_log("Mode %d", WiFi.getMode());
  if (!ESP3DSettings::begin()) {
    esp3d_log("Need reset settings");
    reset();
    // Restart ESP3D
    restart_now();
  }

  // Passwords must be loaded before any command channel (serial, USB serial,
  // network, ...) can start dispatching commands.
  AuthenticationService::begin();

  esp3d_commands.getOutputClient(true);


  // BT do not start automaticaly so should be OK

  // Serial service
  if (!esp3d_serial_service.begin(USE_SERIAL_0)) {
    esp3d_log_e("Error with serial service");
    res = false;
  }
  // Serial bridge
  // Native USB CDC client
  // Setup Filesystem
  // Setup Network
  esp3d_log("Starting Netconfig feature");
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

// Process which handle all input
void Esp3D::handle() {
  if (!_started) {
    return;
  }
  // if need restart
  if (restart) {
    restart_now();
  }
  esp3d_serial_service.handle();
  NetConfig::handle();

}

bool Esp3D::started() { return _started; }

// End ESP3D
bool Esp3D::end() {
  _started = false;
  NetConfig::end();
  esp3d_serial_service.end();
  AuthenticationService::end();
  return true;
}

// Reset ESP3D settings
bool Esp3D::reset() {
  bool resetOk = true;
  if (!esp3d_serial_service.reset()) {
    resetOk = false;
    esp3d_log_e("Reset serial error");
  }
  if (!ESP3DSettings::reset()) {
    esp3d_log_e("Reset settings error");
    resetOk = false;
  }
  return resetOk;
}

// Set Restart flag
void Esp3D::restart_esp(bool need_restart) { restart = need_restart; }

void Esp3D::restart_now() {
  // patch for
  // https://github.com/espressif/arduino-esp32/issues/1912#issuecomment-426247971
  esp3d_log("Restarting");
  if (!esp3d_serial_service.started()) {
    esp3d_serial_service.begin(USE_SERIAL_0);
  }
  esp3d_serial_service.flush();
#if (COMMUNICATION_PROTOCOL == RAW_SERIAL || COMMUNICATION_PROTOCOL == MKS_SERIAL) & defined(ARDUINO_ARCH_ESP8266)
  esp3d_serial_service.swap();
#endif  // COMMUNICATION_PROTOCOL == RAW_SERIAL || COMMUNICATION_PROTOCOL ==
        // MKS_SERIAL
  ESP.restart();
  while (1) {
    delay(1);
  }
}
