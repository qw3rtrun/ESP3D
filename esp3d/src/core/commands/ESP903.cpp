/*
  ESP903.cpp - ESP3D command class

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
#include "../../include/esp3d_config.h"
#include "../../modules/authentication/authentication_service.h"
#include "../../modules/serial/serial_service.h"
#include "../esp3d_commands.h"
#include "../esp3d_settings.h"

#define COMMAND_ID 903
// Get / Set UART pins:
// DEFAULT = TX GPIO1 / RX GPIO3, SWAPPED = TX GPIO15 / RX GPIO13,
// TX2 = TX GPIO2 / RX GPIO3
//[ESP903]<DEFAULT/SWAPPED/TX2> json=<no>, applied at once
void ESP3DCommands::ESP903(int cmd_params_pos, ESP3DMessage* msg) {
  static const char* names[] = {"DEFAULT", "SWAPPED", "TX2"};
  static const uint8_t values[] = {
      ESP_SERIAL_PINS_DEFAULT, ESP_SERIAL_PINS_SWAPPED, ESP_SERIAL_PINS_TX2};
  ESP3DClientType target = msg->origin;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  bool hasError = false;
  String error_msg = "Invalid parameters";
  String ok_msg = "ok";
  bool json = hasTag(msg, cmd_params_pos, "json");
  if (msg->authentication_level == ESP3DAuthenticationLevel::guest) {
    msg->authentication_level = ESP3DAuthenticationLevel::not_authenticated;
    dispatchAuthenticationError(msg, COMMAND_ID, json);
    return;
  }
  String tmpstr = get_clean_param(msg, cmd_params_pos);
  if (tmpstr.length() == 0) {
    uint8_t pins = ESP3DSettings::readByte(ESP_SERIAL_PINS);
    ok_msg = "Unknown";
    for (size_t i = 0; i < sizeof(values); i++) {
      if (values[i] == pins) {
        ok_msg = names[i];
      }
    }
  } else {
    if (msg->authentication_level != ESP3DAuthenticationLevel::admin) {
      dispatchAuthenticationError(msg, COMMAND_ID, json);
      return;
    }
    tmpstr.toUpperCase();
    int found = -1;
    for (size_t i = 0; i < sizeof(values); i++) {
      if (tmpstr == names[i]) {
        found = i;
      }
    }
    if (found < 0) {
      hasError = true;
      error_msg = "Invalid parameter";
    } else if (!ESP3DSettings::writeByte(ESP_SERIAL_PINS, values[found])) {
      hasError = true;
      error_msg = "Set value failed";
    } else {
      esp3d_serial_service.applySettings();
    }
  }
  if (!dispatchAnswer(msg, COMMAND_ID, json, hasError,
                      hasError ? error_msg.c_str() : ok_msg.c_str())) {
    esp3d_log_e("Error sending response to clients");
  }
}
