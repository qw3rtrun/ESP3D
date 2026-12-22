/*
 ESP111.cpp - ESP3D command class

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
#include "../../modules/network/netconfig.h"
#include "../esp3d_commands.h"
#include "../esp3d_settings.h"

#define COMMAND_ID 111
// Get current IP
//[ESP111] ALL
void ESP3DCommands::ESP111(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  ESP3DRequest requestId = msg->request_id;
  (void)requestId;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  bool hasError = false;
  String error_msg = "Invalid parameters";
  String ok_msg = "ok";
  bool showAll = hasTag(msg, cmd_params_pos, "ALL");
  String tmpstr;
  if (msg->authentication_level == ESP3DAuthenticationLevel::guest) {
    msg->authentication_level = ESP3DAuthenticationLevel::not_authenticated;
    dispatchAuthenticationError(msg, COMMAND_ID);
    return;
  }
  if (!showAll) {
    ok_msg = NetConfig::localIP().c_str();
  } else {
    ok_msg = "{\"ip\":\"";
    ok_msg += NetConfig::localIP().c_str();
    ok_msg += "\",\"gw\":\"";
    ok_msg += NetConfig::localGW().c_str();
    ok_msg += "\",\"msk\":\"";
    ok_msg += NetConfig::localMSK().c_str();
    ok_msg += "\",\"dns\":\"";
    ok_msg += NetConfig::localDNS().c_str();
    ok_msg += "\"}";
  }

  if (!dispatchAnswer(msg, COMMAND_ID, hasError,
                      hasError ? error_msg.c_str() : ok_msg.c_str(),
                      !hasError && showAll)) {
    esp3d_log_e("Error sending response to clients");
  }
}
