/*
 handle-command.cpp - ESP3D http handle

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
#include <ESP8266WebServer.h>

#include "../../../core/esp3d_commands.h"
#include "../../../core/esp3d_message.h"
#include "../../../include/esp3d_config.h"
#include "../../authentication/authentication_service.h"
#include "../http_server.h"

// /command?cmd=[ESPxxx]...: run an ESP3D command, the answer is the reply.
// Only [ESPxxx] commands: the UART belongs to the bridge client.
void HTTP_Server::handle_web_command() {
  ESP3DAuthenticationLevel auth_level =
      AuthenticationService::getAuthenticatedLevel();
  if (auth_level == ESP3DAuthenticationLevel::guest) {
    _webserver->send(401, "text/plain", "Wrong authentication!");
    return;
  }
  if (_webserver->hasArg("cmd")) {
    String cmd = _webserver->arg("cmd");
    if (!cmd.endsWith("\n")) {
      cmd += "\n";
    }
    if (!esp3d_commands.is_esp_command((uint8_t*)cmd.c_str(), cmd.length())) {
      HTTP_Server::set_http_headers();
      _webserver->send(400, "text/plain",
                       "error: only [ESPxxx] commands are accepted");
      return;
    }
    ESP3DMessage* msg = esp3d_message_manager.newMsg(
        ESP3DClientType::http, ESP3DClientType::command, (uint8_t*)cmd.c_str(),
        cmd.length(), auth_level);
    if (msg) {
      msg->type = ESP3DMessageType::unique;
      msg->request_id.code = 200;
      esp3d_commands.process(msg);
    } else {
      esp3d_log_e("Cannot create message");
      _webserver->send(500, "text/plain", "Out of memory");
    }
  } else if (_webserver->hasArg("ping") || _webserver->hasArg("PING")) {
    // keep the session alive
    _webserver->send(200);
  } else {
    _webserver->send(400, "text/plain", "Invalid command");
  }
}
