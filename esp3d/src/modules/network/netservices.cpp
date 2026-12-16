/*
  netservices.cpp -  network services functions class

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

#include "netservices.h"

#include <DNSServer.h>

#include "../../core/esp3d_commands.h"
#include "../../core/esp3d_settings.h"
#include "../../include/esp3d_config.h"
#include "../http/http_server.h"
#include "../mDNS/mDNS.h"
#include "../telnet/telnet_server.h"
#include "../websocket/websocket_server.h"
#include "netconfig.h"
const byte DNS_PORT = 53;
DNSServer dnsServer;

bool NetServices::_started = false;
bool NetServices::_restart = false;

bool NetServices::begin() {
  bool res = true;
  _started = false;
  String hostname = ESP3DSettings::readString(ESP_HOSTNAME);
  end();

  esp3d_mDNS.begin(hostname.c_str());

  if (NetConfig::getMode() == ESP_AP_SETUP) {
    // captive portal: every DNS name resolves to the board
    if (!dnsServer.start(DNS_PORT, "*", WiFi.softAPIP())) {
      esp3d_log_e("Failed start Captive Portal");
    }
  }

  if (!HTTP_Server::begin()) {
    res = false;
    esp3d_log_e("HTTP server failed");
  }
  if (!telnet_server.begin()) {
    res = false;
    esp3d_log_e("Telnet server failed");
  }
  if (!websocket_data_server.begin()) {
    res = false;
    esp3d_log_e("WebSocket server failed");
  }
  esp3d_mDNS.addESP3DServices();
  if (!res) {
    end();
  }
  ESP3DHal::wait(1000);
  _started = res;
  return _started;
}
void NetServices::end() {
  _restart = false;
  if (!_started) {
    return;
  }
  _started = false;
  if (NetConfig::getMode() == ESP_AP_SETUP) {
    dnsServer.stop();
  }
  esp3d_mDNS.end();

  HTTP_Server::end();
  websocket_data_server.end();
  telnet_server.end();
}

void NetServices::handle() {
  if (_started) {
    esp3d_mDNS.handle();
    if (NetConfig::getMode() == ESP_AP_SETUP) {
      dnsServer.processNextRequest();
    }
    HTTP_Server::handle();
    websocket_data_server.handle();
    telnet_server.handle();
  }
  if (_restart) {
    begin();
  }
}
