/*
 ESP550.cpp - ESP3D command class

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
#include "../esp3d_commands.h"
#include "../esp3d_settings.h"

#define COMMAND_ID 510

// check one timeout value (minutes), before any write
static bool isValidTimeout(ESP3DSettingIndex index, const String& value) {
  if (value.length() == 0 || value.length() > 3) {
    return false;
  }
  for (uint i = 0; i < value.length(); i++) {
    if (!isdigit(value[i])) {
      return false;
    }
  }
  int ivalue = value.toInt();
  return ivalue <= 255 &&
         ESP3DSettings::isValidByteSetting((uint8_t)ivalue, index);
}

// set/display the HTTP session time out (in min, 0 = never)
//[ESP510]<timeout> json=<no>
void ESP3DCommands::ESP510(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  bool hasError = false;
  String error_msg = "Invalid parameters";
  String ok_msg = "ok";
  bool json = hasTag(msg, cmd_params_pos, "json");
  if (msg->authentication_level != ESP3DAuthenticationLevel::admin) {
    msg->authentication_level = ESP3DAuthenticationLevel::not_authenticated;
    dispatchAuthenticationError(msg, COMMAND_ID, json);
    return;
  }
  String tmpstr = get_clean_param(msg, cmd_params_pos);
  if (tmpstr.length() == 0) {
    ok_msg = String(ESP3DSettings::readByte(ESP_SESSION_TIMEOUT));
  } else if (!isValidTimeout(ESP_SESSION_TIMEOUT, tmpstr)) {
    hasError = true;
    error_msg = "Invalid timeout";
  } else if (ESP3DSettings::writeByte(ESP_SESSION_TIMEOUT,
                                      (uint8_t)tmpstr.toInt())) {
    AuthenticationService::setSessionTimeout(1000 * 60 * tmpstr.toInt());
  } else {
    hasError = true;
    error_msg = "Set failed";
  }
  if (!dispatchAnswer(msg, COMMAND_ID, json, hasError,
                      hasError ? error_msg.c_str() : ok_msg.c_str())) {
    esp3d_log_e("Error sending response to clients");
  }
}
