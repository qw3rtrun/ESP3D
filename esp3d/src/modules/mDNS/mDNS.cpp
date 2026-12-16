/*
   mDNS.cpp - ESP3D mDNS encapsulation class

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
// #define ESP_LOG_FEATURE LOG_OUTPUT_SERIAL0
#include "../../include/esp3d_config.h"


#include "../../core/esp3d_commands.h"
#include "../../core/esp3d_settings.h"
#include "mDNS.h"

#include <ESP8266mDNS.h>
#include "../http/http_server.h"
#include "../telnet/telnet_server.h"
#include "../websocket/websocket_server.h"
#include "../../core/esp3d_hal.h"
#include "../../core/esp3d_string.h"
// Helper: addServiceTxt with bool return on ESP32 (const char* overload returns void)
// On ESP8266 addServiceTxt also returns void, so we always return true there.
static bool esp3d_mdns_add_txt(const char* svc, const char* proto,
                                const char* key, const char* val) {
  MDNS.addServiceTxt(svc, proto, key, val);
  return true;
}

mDNS_Service esp3d_mDNS;

#define MDNS_SERVICE_NAME "esp3d"
#define MDNS_SERVICE_TYPE "tcp"
#define MDNS_DEVICE_INFO_SERVICE "device-info"

mDNS_Service::mDNS_Service() {
  _started = false;
  _hostname = "";
  _port = 0;
  _currentQueryCount = 0;
  _currentQueryTxtCount = 0;
  _hMDNSServiceQuery = 0;
}

bool mDNS_Service::begin(const char* hostname) {
  if (_started) {
    end();
  }
  if (WiFi.getMode() != WIFI_AP) {
    _hostname = hostname;
    _hostname.toLowerCase();
    esp3d_log("Start mdsn for %s", _hostname.c_str());
    if (!MDNS.begin(_hostname.c_str())) {
      esp3d_commands.dispatch("mDNS failed to start",
                              ESP3DClientType::all_clients, no_id,
                              ESP3DMessageType::unique, ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
      _started = false;
    } else {
      String stmp = "mDNS started with '" + _hostname + ".local'";
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients,
                                no_id, ESP3DMessageType::unique,
                                ESP3DClientType::system,
                                ESP3DAuthenticationLevel::admin);
      }
      _started = true;
    }
  }
  return _started;
}
void mDNS_Service::end() {
  _currentQueryCount = 0;
  _currentQueryTxtCount = 0;
  if (!_started || WiFi.getMode() == WIFI_AP) {
    return;
  }
  _started = false;

  if (_hMDNSServiceQuery) {
    esp3d_log("Remove mdns service for %s", _hostname.c_str());
    if (!MDNS.removeServiceQuery(_hMDNSServiceQuery)) {
      esp3d_log_e("failed");
    }
  }
  _hMDNSServiceQuery = 0;
  esp3d_log("Remove mdns for %s", _hostname.c_str());
  if (!MDNS.removeService(_hostname.c_str(), MDNS_SERVICE_NAME,
                          MDNS_SERVICE_TYPE)) {
    esp3d_log_e("failed");
  }
  if (!MDNS.removeService(_hostname.c_str(), "http", "tcp")) {
    esp3d_log_e("failed");
  }
  if (!MDNS.removeService(_hostname.c_str(), "telnet", "tcp")) {
    esp3d_log_e("failed");
  }
  if (!MDNS.removeService(_hostname.c_str(), "websocket", "tcp")) {
    esp3d_log_e("failed");
  }
  if (!MDNS.removeService(_hostname.c_str(), MDNS_DEVICE_INFO_SERVICE,
                          MDNS_SERVICE_TYPE)) {
    esp3d_log_e("failed");
  }
  MDNS.end();
  _hostname = "";
  _port = 0;
}
// call back function for mDNS service query
// currently not used, but necessary to setup the service query
void MDNSServiceQueryCallback(MDNSResponder::MDNSServiceInfo serviceInfo,
                              MDNSResponder::AnswerType answerType,
                              bool p_bSetContent) {}
void mDNS_Service::addESP3DServices(uint16_t port) {
  // Port 0 means auto-detect: first active service port will be used.
  // Note: the ESP Arduino mDNS stack rejects port 0 at service registration
  // (addService returns false), even though DNS-SD standard allows it.
  _port = port;
  if (WiFi.getMode() == WIFI_AP) {
    return;
  }
  // Register individual services first, capturing the first available port
  MDNS.addService("http", "tcp", HTTP_Server::port());
  if (_port == 0) _port = HTTP_Server::port();
  MDNS.addService("telnet", "tcp", telnet_server.port());
  if (_port == 0) _port = telnet_server.port();
  MDNS.addService("websocket", "tcp", websocket_data_server.port());
  if (!esp3d_mdns_add_txt("websocket", "tcp", "uri", "/")) {
    esp3d_log_e("Failed to add TXT websocket/uri");
  }
  // subprotocol of the data server (esp3d-v1), as negotiated in the handshake
  if (!esp3d_mdns_add_txt("websocket", "tcp", "subprotocol",
                          websocket_data_server.getProtocol())) {
    esp3d_log_e("Failed to add TXT websocket/subprotocol");
  }
  if (_port == 0) _port = websocket_data_server.port();
  // No active service found - register esp3d and device-info with 8080
  if (_port == 0) {
    _port = 8080; 
    esp3d_log("No active service port, using 8080 for esp3d and device-info registration");
  }
  // Main esp3d service (port = first active service port)
  MDNS.addService(MDNS_SERVICE_NAME, MDNS_SERVICE_TYPE, _port);
  if (!esp3d_mdns_add_txt(MDNS_SERVICE_NAME, MDNS_SERVICE_TYPE, "firmware",
                          ESP3D_CODE_BASE)) {
    esp3d_log_e("Failed to add TXT firmware");
  }
  if (!esp3d_mdns_add_txt(MDNS_SERVICE_NAME, MDNS_SERVICE_TYPE, "version",
                          FW_VERSION)) {
    esp3d_log_e("Failed to add TXT version");
  }
// Device info service - ESP8266 version: minimal records only to avoid OOM.
// The mDNS parser needs heap to process incoming packets; too many TXT records
// exhaust it and cause crashes.
  if (MDNS.addService(MDNS_DEVICE_INFO_SERVICE, MDNS_SERVICE_TYPE, _port)) {
    esp3d_mdns_add_txt(MDNS_DEVICE_INFO_SERVICE, MDNS_SERVICE_TYPE, "board",
                       ESP3DSettings::TargetBoard());
  } else {
    esp3d_log_e("Failed to add service " MDNS_DEVICE_INFO_SERVICE);
  }
  _hMDNSServiceQuery = MDNS.installServiceQuery(
      MDNS_SERVICE_NAME, MDNS_SERVICE_TYPE, MDNSServiceQueryCallback);
  if (_hMDNSServiceQuery) {
    esp3d_log("MDNS Service query services installed.");
  } else {
    esp3d_log_e("MDNS Service query services installation failed.");
  }
}

void mDNS_Service::handle() {
  if (WiFi.getMode() == WIFI_AP) {
    return;
  }
  MDNS.update();
}

uint16_t mDNS_Service::servicesCount() {
  _currentQueryCount = 0;
  if (WiFi.getMode() == WIFI_AP) {
    return _currentQueryCount;
  }
  if (_hMDNSServiceQuery) {
    _currentQueryCount = MDNS.answerCount(_hMDNSServiceQuery);
  }
  return _currentQueryCount;
}

const char* mDNS_Service::answerHostname(uint16_t index) {
  static String tmp;
  if (WiFi.getMode() == WIFI_AP || _currentQueryCount == 0 ||
      index >= _currentQueryCount) {
    return "";
  }
  tmp = MDNS.answerHostDomain(_hMDNSServiceQuery, index);
  return tmp.c_str();
}

const char* mDNS_Service::answerIP(uint16_t index) {
  static String tmp;
  if (WiFi.getMode() == WIFI_AP || _currentQueryCount == 0 ||
      index >= _currentQueryCount) {
    return "";
  }
  tmp = MDNS.answerIP4Address(_hMDNSServiceQuery, index, 0).toString();
  return tmp.c_str();
}

uint16_t mDNS_Service::answerPort(uint16_t index) {
  if (WiFi.getMode() == WIFI_AP || _currentQueryCount == 0 ||
      index >= _currentQueryCount) {
    return 0;
  }
  return MDNS.answerPort(_hMDNSServiceQuery, index);
}

uint16_t mDNS_Service::answerTxtCount(uint16_t index) {
  _currentQueryTxtCount = 0;
  if (WiFi.getMode() == WIFI_AP || _currentQueryCount == 0 ||
      index >= _currentQueryCount) {
    return _currentQueryTxtCount;
  }
  if (!_hMDNSServiceQuery || !MDNS.hasAnswerTxts(_hMDNSServiceQuery, index)) {
    return _currentQueryTxtCount;
  }
  String txt = MDNS.answerTxts(_hMDNSServiceQuery, index);
  for (uint i = 0; i < txt.length(); i++) {
    if (txt[i] == ';') {
      _currentQueryTxtCount++;
    }
  }
  // there are n+1 number of ';'
  _currentQueryTxtCount++;
  return _currentQueryTxtCount;
}

const char* mDNS_Service::answerTxtKey(uint16_t index, uint16_t txtIndex) {
  static String tmp;
  if (WiFi.getMode() == WIFI_AP || _currentQueryCount == 0 ||
      index >= _currentQueryCount || txtIndex >= _currentQueryTxtCount ||
      _currentQueryTxtCount == 0) {
    return "";
  }
  String txt = MDNS.answerTxts(_hMDNSServiceQuery, index);
  esp3d_log("txt: %s", txt.c_str());
  String keyValue = "";
  bool found = false;
  if (txt.indexOf(";") == -1) {
    keyValue = txt;
  } else {
    uint currentIndex = 0;
    uint pos = 0;
    while (!found) {
      int posend = txt.indexOf(";", pos);
      if (posend == -1) {
        posend = txt.length();
      }
      keyValue = txt.substring(pos, posend);
      if (currentIndex == txtIndex) {
        found = true;
      } else {
        pos = posend + 1;
        currentIndex++;
      }
    }
  }
  for (uint p = 0; p < keyValue.length(); p++) {
    if (keyValue[p] == '=') {
      tmp = keyValue.substring(0, p);
    }
  }
  return tmp.c_str();
}

const char* mDNS_Service::answerTxt(uint16_t index, uint16_t txtIndex) {
  static String tmp;
  if (WiFi.getMode() == WIFI_AP || _currentQueryCount == 0 ||
      index >= _currentQueryCount || txtIndex >= _currentQueryTxtCount ||
      _currentQueryTxtCount == 0) {
    return "";
  }
  String txt = MDNS.answerTxts(_hMDNSServiceQuery, index);
  esp3d_log("txt: %s", txt.c_str());
  String keyValue = "";
  bool found = false;
  if (txt.indexOf(";") == -1) {
    keyValue = txt;
  } else {
    uint currentIndex = 0;
    uint pos = 0;
    while (!found) {
      int posend = txt.indexOf(";", pos);
      if (posend == -1) {
        posend = txt.length();
      }
      keyValue = txt.substring(pos, posend);
      if (currentIndex == txtIndex) {
        found = true;
      } else {
        pos = posend + 1;
        currentIndex++;
      }
    }
  }
  for (uint p = 0; p < keyValue.length(); p++) {
    if (keyValue[p] == '=') {
      tmp = keyValue.substring(p + 1, keyValue.length());
    }
  }
  return tmp.c_str();
}

mDNS_Service::~mDNS_Service() { end(); }

