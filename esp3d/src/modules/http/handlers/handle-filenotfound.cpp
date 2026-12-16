/*
 handle-filenotfound.cpp - ESP3D http handle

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
#include "../../../include/esp3d_config.h"
#include "../http_server.h"
#include <ESP8266WebServer.h>

#include "../../network/netconfig.h"

// Unknown path: in AP setup mode send every request to the web app (captive
// portal), otherwise 404
void HTTP_Server::handle_not_found() {
  HTTP_Server::set_http_headers();
  if (NetConfig::getMode() == ESP_AP_SETUP) {
    String location = "http://";
    location += NetConfig::localIP();
    location += "/";
    _webserver->sendHeader("Location", location);
    _webserver->send(302);
    return;
  }
  _webserver->send(404);
}
