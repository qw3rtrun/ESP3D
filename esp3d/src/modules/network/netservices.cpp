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

#include "../../core/esp3d_commands.h"
#include "../../core/esp3d_settings.h"
#include "../../include/esp3d_config.h"
#include "netconfig.h"

#include "../mDNS/mDNS.h"
#include "../telnet/telnet_server.h"
#include "../http/http_server.h"
#include "../websocket/websocket_server.h"
#include <DNSServer.h>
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
    // if DNSServer is started with "*" for domain name, it will reply with
    // provided IP to all DNS request
    if (dnsServer.start(DNS_PORT, "*", WiFi.softAPIP())) {
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(
            "Captive Portal started", ESP3DClientType::all_clients, no_id,
            ESP3DMessageType::unique, ESP3DClientType::system,
            ESP3DAuthenticationLevel::admin);
      }
    } else {
      esp3d_log_e("Failed start Captive Portal");
      esp3d_commands.dispatch("Failed start Captive Portal",
                              ESP3DClientType::all_clients, no_id,
                              ESP3DMessageType::unique, ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
    }
  }

  if (!HTTP_Server::begin()) {
    res = false;
    esp3d_log_e("HTTP server failed");
    esp3d_commands.dispatch("HTTP server failed", ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  } else {
    if (HTTP_Server::started()) {
      String stmp = "HTTP server started port " + String(HTTP_Server::port());
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients,
                                no_id, ESP3DMessageType::unique,
                                ESP3DClientType::system,
                                ESP3DAuthenticationLevel::admin);
      }
    }
  }
  if (!telnet_server.begin()) {
    res = false;
    esp3d_log_e("Telnet server failed");
    esp3d_commands.dispatch("Telnet server failed",
                            ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  } else {
    if (telnet_server.started()) {
      String stmp =
          "Telnet server started port " + String(telnet_server.port());
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients,
                                no_id, ESP3DMessageType::unique,
                                ESP3DClientType::system,
                                ESP3DAuthenticationLevel::admin);
      }
    }
  }
  if (!raw_telnet_server.begin()) {
    res = false;
    esp3d_log_e("Raw telnet server failed");
    esp3d_commands.dispatch("Raw telnet server failed",
                            ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  } else {
    if (raw_telnet_server.started()) {
      String stmp = "Raw telnet server started port " +
                    String(raw_telnet_server.port());
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients,
                                no_id, ESP3DMessageType::unique,
                                ESP3DClientType::system,
                                ESP3DAuthenticationLevel::admin);
      }
    }
  }
  if (!websocket_data_server.begin(
          ESP3DSettings::readUint32(ESP_WEBSOCKET_PORT))) {
    esp3d_log_e("Failed start Terminal Web Socket");
    esp3d_commands.dispatch("Failed start Terminal Web Socket",
                            ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  } else {
    if (websocket_data_server.started()) {
      String stmp = "Websocket server started port " +
                    String(websocket_data_server.port());
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients,
                                no_id, ESP3DMessageType::unique,
                                ESP3DClientType::system,
                                ESP3DAuthenticationLevel::admin);
      }
    }
  }
  if (!websocket_terminal_server.begin()) {
    esp3d_log_e("Failed start Terminal Web Socket");
    esp3d_commands.dispatch("Failed start Terminal Web Socket",
                            ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  }
  esp3d_mDNS.addESP3DServices();
  if (!res) {
    end();
  }
  ESP3DHal::wait(1000);
  esp3d_commands.dispatch(NetConfig::localIP().c_str(),
                          ESP3DClientType::all_clients, no_id,
                          ESP3DMessageType::unique, ESP3DClientType::system,
                          ESP3DAuthenticationLevel::admin);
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

  websocket_terminal_server.end();
  HTTP_Server::end();
  websocket_data_server.end();
  telnet_server.end();
  raw_telnet_server.end();
}

void NetServices::handle() {
  if (_started) {
    esp3d_mDNS.handle();
    if (NetConfig::getMode() == ESP_AP_SETUP) {
      dnsServer.processNextRequest();
    }
    HTTP_Server::handle();
    websocket_data_server.handle();
    websocket_terminal_server.handle();
    telnet_server.handle();
    raw_telnet_server.handle();
  }
  if (_restart) {
    begin();
  }
}
