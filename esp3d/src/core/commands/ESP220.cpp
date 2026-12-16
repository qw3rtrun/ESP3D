/*
 ESP220.cpp - ESP3D command class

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

#define COMMAND_ID 220

// Get ESP pins definition
// output is JSON or plain text according parameter
//[ESP220]json=<no>
void ESP3DCommands::ESP220(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  ESP3DRequest requestId = msg->request_id;
  (void)requestId;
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
  if (tmpstr.length() != 0) {
    hasError = true;
    error_msg = "This command doesn't take parameters";
    esp3d_log_e("%s", error_msg.c_str());
  } else {
    ok_msg = "";
    if (json) {
      ok_msg = "{\"cmd\":\"220\",\"status\":\"ok\",\"data\":[";
    } else {
      ok_msg = "Pins:\n";
    }
    msg->type = ESP3DMessageType::head;
    if (!dispatch(msg, ok_msg.c_str())) {
      esp3d_log_e("Error sending response to clients");
      return;
    }
    bool isFirst = true;
    bool hasPin = false;
#if SD_DEVICE_CONNECTION == ESP_SHARED_SD && defined(ESP_FLAG_SHARED_SD_PIN)
    //   SD SWITCH
    tmpstr = String(ESP_FLAG_SHARED_SD_PIN);
    if (!dispatchIdValue(json, " SD SWITCH", tmpstr.c_str(), target, requestId,
                         isFirst)) {
      return;
    }
    hasPin = true;
#endif  // SD_DEVICE_CONNECTION == ESP_SHARED_SD
    if (!hasPin) {
      tmpstr = "NO PIN";
      if (!dispatchIdValue(json, " PIN", tmpstr.c_str(), target, requestId,
                           isFirst)) {
        return;
      }
    }
    if (json) {
      if (!dispatch("]}", target, requestId, ESP3DMessageType::tail)) {
        esp3d_log_e("Error sending answer to clients");
      }
    } else {
      {
        tmpstr = "ok\n";
        if (!dispatch(tmpstr.c_str(), target, requestId,
                      ESP3DMessageType::tail)) {
          esp3d_log_e("Error sending answer to clients");
        }
      }
    }
    return;
  }
  if (!dispatchAnswer(msg, COMMAND_ID, json, hasError,
                      hasError ? error_msg.c_str() : ok_msg.c_str())) {
    esp3d_log_e("Error sending response to clients");
  }
}
