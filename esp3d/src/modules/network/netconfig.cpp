/*
  netconfig.cpp -  network functions class

  Copyright (c) 2018 Luc Lebosse. All rights reserved.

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
#define RADIO_OFF_MSG "WiFi Off"
#include "netconfig.h"
#include "../wifi/wificonfig.h"
#include "../../core/esp3d_commands.h"
#include "../../core/esp3d_settings.h"
#include "../../core/esp3d_string.h"
#include "netservices.h"


String NetConfig::_hostname = "";
bool NetConfig::_needReconnect2AP = false;
bool NetConfig::_events_registered = false;
bool NetConfig::_started = false;
uint8_t NetConfig::_mode = ESP_NO_NETWORK;

// just simple helper to convert mac address to string
char* NetConfig::mac2str(uint8_t mac[8]) {
  static char macstr[18];
  if (0 > sprintf(macstr, "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1],
                  mac[2], mac[3], mac[4], mac[5])) {
    strcpy(macstr, "00:00:00:00:00:00");
  }
  return macstr;
}

/**
 * Helper to convert  IP string to int
 */
uint32_t NetConfig::IP_int_from_string(const char* s) {
  uint32_t ip_int = 0;
  IPAddress ipaddr;
  if (ipaddr.fromString(s)) {
    ip_int = ipaddr;
  }
  return ip_int;
}

/**
 * Helper to convert int to IP string
 */
String NetConfig::IP_string_from_int(uint32_t ip_int) {
  IPAddress ipaddr(ip_int);
  return ipaddr.toString();
}

/**
 * Get IP Integer what ever is enabled
 */
IPAddress NetConfig::localIPAddress() {
  IPAddress current_ip = IPAddress(0, 0, 0, 0);
  if (WiFi.getMode() == WIFI_STA) {
    current_ip = WiFi.localIP();
  } else if (WiFi.getMode() == WIFI_AP) {
    current_ip = WiFi.softAPIP();
  }

  return current_ip;
}

/**
 * Get IP string what ever is enabled
 */
String NetConfig::localIP() {
  static String currentIP = "";
  if (WiFi.getMode() == WIFI_STA) {
    currentIP = WiFi.localIP().toString();
  } else if (WiFi.getMode() == WIFI_AP) {
    currentIP = WiFi.softAPIP().toString();
  }
  if (currentIP.length() == 0) {
    currentIP = "0.0.0.0";
  }
  return currentIP;
}

/**
 * Get Gateway IP string what ever is enabled
 */
String NetConfig::localGW() {
  static String currentIP = "";
  if (WiFi.getMode() == WIFI_STA) {
    currentIP = WiFi.localIP().toString();
  } else if (WiFi.getMode() == WIFI_AP) {
    currentIP = WiFiConfig::getAPGateway().toString();
  }
  if (currentIP.length() == 0) {
    currentIP = "0.0.0.0";
  }
  return currentIP;
}

/**
 * Get Network mask string what ever is enabled
 */
String NetConfig::localMSK() {
  static String currentIP = "";
  if (WiFi.getMode() == WIFI_STA) {
    currentIP = WiFi.subnetMask().toString();
  } else if (WiFi.getMode() == WIFI_AP) {
    currentIP = WiFiConfig::getAPSubnet().toString();
  }
  if (currentIP.length() == 0) {
    currentIP = "0.0.0.0";
  }
  return currentIP;
}

/**
 * Get DNS IP string what ever is enabled
 */
String NetConfig::localDNS() {
  static String currentIP = "";
  if (WiFi.getMode() == WIFI_STA) {
    currentIP = WiFi.dnsIP().toString();
  } else if (WiFi.getMode() == WIFI_AP) {
    currentIP = WiFi.softAPIP().toString();
  }
  if (currentIP.length() == 0) {
    currentIP = "0.0.0.0";
  }
  return currentIP;
}

// wifi event
void NetConfig::onWiFiEvent(WiFiEvent_t event) {
  switch (event) {
    case WIFI_EVENT_STAMODE_CONNECTED:
      _needReconnect2AP = false;
      break;
    case WIFI_EVENT_STAMODE_DISCONNECTED: {
      if (_started) {
        esp3d_commands.dispatch("Disconnected", ESP3DClientType::all_clients,
                                no_id, ESP3DMessageType::unique,
                                ESP3DClientType::system,
                                ESP3DAuthenticationLevel::admin);
        //_needReconnect2AP = true;
      }
    } break;
    case WIFI_EVENT_STAMODE_GOT_IP: {
    } break;
    case WIFI_EVENT_SOFTAPMODE_STACONNECTED: {
      esp3d_commands.dispatch("New client", ESP3DClientType::all_clients, no_id,
                              ESP3DMessageType::unique, ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
    } break;
    default:
      break;
  }
}

void NetConfig::setMode(uint8_t mode) { _mode = mode; }

uint8_t NetConfig::getMode() { return _mode; }

/**
 * begin WiFi setup
 */
bool NetConfig::begin() {
  bool res = false;
  // clear everything
  end();
  int8_t espMode = ESP3DSettings::readByte(ESP_RADIO_MODE);
  esp3d_log("Starting Network");
  if (espMode != ESP_NO_NETWORK) {
    if (ESP3DSettings::isVerboseBoot()) {
      esp3d_commands.dispatch("Starting Network", ESP3DClientType::all_clients,
                              no_id, ESP3DMessageType::unique,
                              ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
    }
  }
  // setup events
  if (!_events_registered) {
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
    WiFi.onEvent(NetConfig::onWiFiEvent, WIFI_EVENT_ANY);
#pragma GCC diagnostic pop
    _events_registered = true;
  }
  // Get hostname
  _hostname = ESP3DSettings::readString(ESP_HOSTNAME);
  _mode = espMode;
  if (espMode == ESP_NO_NETWORK) {
    esp3d_commands.dispatch("Disable Network", ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
    WiFi.mode(WIFI_OFF);
    if (ESP3DSettings::isVerboseBoot()) {
      esp3d_commands.dispatch(RADIO_OFF_MSG, ESP3DClientType::all_clients,
                              no_id, ESP3DMessageType::unique,
                              ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
    }
    return true;
  }
  if ((espMode == ESP_AP_SETUP) || (espMode == ESP_WIFI_AP) ||
      (espMode == ESP_WIFI_STA)) {
    esp3d_commands.dispatch("Setup wifi", ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
    res = WiFiConfig::begin(espMode);
  }
  // if Eth and no Eth enabled let's go to no network
  if (espMode == ESP_ETH_STA) {
    espMode = ESP_NO_NETWORK;
  }

  // if BT and no BT enabled let's go to no network
  if (espMode == ESP_BT) {
    espMode = ESP_NO_NETWORK;
  }

  if (espMode == ESP_NO_NETWORK) {
    esp3d_commands.dispatch("Disable Network", ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
    WiFi.mode(WIFI_OFF);
    if (ESP3DSettings::isVerboseBoot()) {
      esp3d_commands.dispatch(RADIO_OFF_MSG, ESP3DClientType::all_clients,
                              no_id, ESP3DMessageType::unique,
                              ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
    }
    return true;
  }
  // if network is up, let's start services
  if (res) {
    _started = true;
    bool start_services = false;
    if (WiFiConfig::started()) {
      start_services = true;
    }
    if (start_services) {
      esp3d_log("Starting service");
      res = NetServices::begin();
    }
  }
  // work around as every services seems reset the AP name
  ESP3D_LOG_NETWORK_INIT_FN
  if (res) {
    esp3d_log("Network config started");

  } else {
    end();
    esp3d_log_e("Network config failed");
  }
  return res;
}

/**
 * End WiFi
 */

void NetConfig::end() {
  NetServices::end();
  ESP3D_LOG_NETWORK_END_FN
  _mode = ESP_NO_NETWORK;
  WiFiConfig::end();
  _needReconnect2AP = false;

  _started = false;
}

const char* NetConfig::hostname(bool fromsettings) {
  if (fromsettings) {
    _hostname = ESP3DSettings::readString(ESP_HOSTNAME);
    return _hostname.c_str();
  }
  if (WiFi.getMode() != WIFI_OFF) {
    _hostname = WiFiConfig::hostname();
    return _hostname.c_str();
  }

  return _hostname.c_str();
}

/**
 * Handle not critical actions that must be done in sync environement
 */

void NetConfig::handle() {
  if (_started) {
    if (_needReconnect2AP) {
      if (WiFi.getMode() != WIFI_OFF) {
        begin();
      }
    }
    WiFiConfig::handle();
    NetServices::handle();
    // Debug
    ESP3D_LOG_NETWORK_HANDLE_FN
  }
}

bool NetConfig::isIPModeDHCP(uint8_t mode) {
  bool started = false;
  (void)mode;
  started = (wifi_station_dhcpc_status() == DHCP_STARTED);
  return started;
}

bool NetConfig::isDHCPServer(uint8_t mode) {
  bool itis = false;
  (void)mode;
  itis = (wifi_softap_dhcps_status() == DHCP_STARTED);
  return itis;
}

