/*
 ESP800.cpp - ESP3D command class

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
#include "../../modules/bridge/uart_bridge.h"
#include "../../modules/network/netconfig.h"
#include "../../modules/telnet/telnet_server.h"
#include "../../modules/websocket/websocket_server.h"
#include "../../modules/wifi/wificonfig.h"
#include "../esp3d_commands.h"
#include "../esp3d_settings.h"

#define COMMAND_ID 800
// get fw capabilities
// eventually set time with pc time
// output is JSON or plain text according parameter
//[ESP800]json=<no> <setup=0/1>
void ESP3DCommands::ESP800(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  ESP3DRequest requestId = msg->request_id;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  String setupparam = get_param(msg, cmd_params_pos, "setup=");
  bool json = hasTag(msg, cmd_params_pos, "json");
  String tmpstr;
  if (msg->authentication_level == ESP3DAuthenticationLevel::guest) {
    dispatchAuthenticationError(msg, COMMAND_ID, json);
    return;
  }
  if (setupparam.length() > 0) {
    if (!ESP3DSettings::writeByte(ESP_SETUP, setupparam == "1" ? 1 : 0)) {
      // not blocking error
      esp3d_log_e("Error writing setup state");
    }
  }
  if (json) {
    tmpstr = "{\"cmd\":\"800\",\"status\":\"ok\",\"data\":{";

  } else {
    tmpstr = "Capabilities:\n";
  }
  msg->type = ESP3DMessageType::head;
  if (!dispatch(msg, tmpstr.c_str())) {
    esp3d_log_e("Error sending response to clients");
    return;
  }
  // list capabilities
  tmpstr = "";
#if defined(SHORT_BUILD_VERSION)
  tmpstr += SHORT_BUILD_VERSION;
  tmpstr += "-";
#endif  // SHORT_BUILD_VERSION
  tmpstr += FW_VERSION;
  // FW version
  if (!dispatchKeyValue(json, "FWVersion", tmpstr.c_str(), target, requestId,
                        false, true)) {
    return;
  }
  // Setup done
  tmpstr = ESP3DSettings::readByte(ESP_SETUP) == 0 ? "Enabled" : "Disabled";
  if (!dispatchKeyValue(json, "Setup", tmpstr.c_str(), target, requestId)) {
    return;
  }

  // Authentication
  tmpstr = "Enabled";
  if (!dispatchKeyValue(json, "Authentication", tmpstr.c_str(), target,
                        requestId)) {
    return;
  }

  // Bridge: raw TCP and WebSocket ports (0 = off), current UART client
  tmpstr = String(telnet_server.port());
  if (!dispatchKeyValue(json, "TelnetPort", tmpstr.c_str(), target,
                        requestId)) {
    return;
  }
  tmpstr = String(websocket_data_server.port());
  if (!dispatchKeyValue(json, "WebSocketPort", tmpstr.c_str(), target,
                        requestId)) {
    return;
  }
  if (!dispatchKeyValue(json, "UARTClient", uart_bridge.ownerName(), target,
                        requestId)) {
    return;
  }
  // Hostname
  tmpstr = NetConfig::hostname();
  if (!dispatchKeyValue(json, "Hostname", tmpstr.c_str(), target, requestId)) {
    return;
  }
  if (WiFiConfig::started()) {
    // WiFi mode
    tmpstr = (WiFi.getMode() == WIFI_AP) ? "AP" : "STA";
    if (!dispatchKeyValue(json, "WiFiMode", tmpstr.c_str(), target,
                          requestId)) {
      return;
    }
  }
  // Update
  if (ESP3DHal::maxUpdateSize() != 0) {
    tmpstr = "Enabled";
  } else {
    tmpstr = "Disabled";
  }
  if (!dispatchKeyValue(json, "WebUpdate", tmpstr.c_str(), target, requestId)) {
    return;
  }

  // end of list
  if (json) {
    if (!dispatch("}}", target, requestId, ESP3DMessageType::tail)) {
      esp3d_log_e("Error sending answer to clients");
    }
  } else {
    {
      if (!dispatch("ok\n", target, requestId, ESP3DMessageType::tail)) {
        esp3d_log_e("Error sending answer to clients");
      }
    }
  }
}
