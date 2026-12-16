/*
  wificonfig.cpp -  wifi functions class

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
#include "../../core/esp3d_commands.h"
#include "../../core/esp3d_settings.h"
#include "../network/netconfig.h"
#include "../wifi/wificonfig.h"


const uint8_t DEFAULT_AP_MASK_VALUE[] = {255, 255, 255, 0};

// How often the setup fallback looks for the STA network again
#ifndef STA_FALLBACK_RETRY_INTERVAL
#define STA_FALLBACK_RETRY_INTERVAL 120000
#endif  // STA_FALLBACK_RETRY_INTERVAL

IPAddress WiFiConfig::_ap_gateway;
IPAddress WiFiConfig::_ap_subnet;
bool WiFiConfig::_inStaFallback = false;
bool WiFiConfig::_retryScanRunning = false;
uint32_t WiFiConfig::_lastRetry = 0;

const char* WiFiConfig::hostname() {
  static String tmp;
  if (WiFi.getMode() == WIFI_AP) {
    // No API for AP
    tmp = NetConfig::hostname(true);
  } else {
    tmp = WiFi.hostname();
  }
  return tmp.c_str();
}

/*
 * Get WiFi signal strength
 */

int32_t WiFiConfig::getSignal(int32_t RSSI, bool filter) {
  if (RSSI < MIN_RSSI && filter) {
    return 0;
  }
  if (RSSI <= -100 && !filter) {
    return 0;
  }
  if (RSSI >= -50) {
    return 100;
  }
  return (2 * (RSSI + 100));
}

/*
 * Connect client to AP
 */

bool WiFiConfig::ConnectSTA2AP() {
  String msg, msg_out;
  uint8_t count = 0;
  uint8_t dot = 0;
  wl_status_t status = WiFi.status();
  esp3d_log("Connecting");
  if (!ESP3DSettings::isVerboseBoot()) {
    esp3d_commands.dispatch("Connecting", ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  }
  while (status != WL_CONNECTED && count < 40) {
    switch (status) {
      case WL_NO_SSID_AVAIL:
        msg = "No SSID";
        break;
      case WL_CONNECT_FAILED:
        msg = "Connection failed";
        break;
      case WL_CONNECTED:
        break;
      default:
        if ((dot > 3) || (dot == 0)) {
          dot = 0;
          msg_out = "Connecting";
        }
        msg_out += ".";
        msg = msg_out;
        esp3d_log("...");
        dot++;
        break;
    }
    if (ESP3DSettings::isVerboseBoot()) {
      esp3d_commands.dispatch(msg.c_str(), ESP3DClientType::all_clients, no_id,
                              ESP3DMessageType::unique, ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
    }
    ESP3DHal::wait(500);
    count++;
    status = WiFi.status();
  }
  if (ESP3DSettings::isVerboseBoot()) {
    esp3d_commands.dispatch(msg.c_str(), ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  }
  return (status == WL_CONNECTED);
}

/*
 * Start client mode (Station)
 */
bool WiFiConfig::StartSTA() {
  esp3d_log("StartSTA");
  if ((WiFi.getMode() == WIFI_AP) || (WiFi.getMode() == WIFI_AP_STA)) {
    WiFi.softAPdisconnect();
  }
  WiFi.enableAP(false);
  WiFi.enableSTA(true);
  WiFi.mode(WIFI_STA);
  // Get parameters for STA
  String SSID = ESP3DSettings::readString(ESP_STA_SSID);
  String password = ESP3DSettings::readString(ESP_STA_PASSWORD);

  if (ESP3DSettings::readByte(ESP_STA_IP_MODE) != DHCP_MODE) {
    int32_t IP = ESP3DSettings::read_IP(ESP_STA_IP_VALUE);
    int32_t GW = ESP3DSettings::read_IP(ESP_STA_GATEWAY_VALUE);
    int32_t MK = ESP3DSettings::read_IP(ESP_STA_MASK_VALUE);
    int32_t DNS = ESP3DSettings::read_IP(ESP_STA_DNS_VALUE);
    IPAddress ip(IP), mask(MK), gateway(GW), dns(DNS);
    WiFi.config(ip, gateway, mask, dns);
  }

  if (ESP3DSettings::isVerboseBoot()) {
    String stmp;
    stmp = "Connecting to '" + SSID + "'";
    esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  }
  if (WiFi.begin(SSID.c_str(),
                 (password.length() > 0) ? password.c_str() : nullptr)) {
    WiFi.setSleepMode(WIFI_NONE_SLEEP);
    WiFi.hostname(NetConfig::hostname(true));
    return ConnectSTA2AP();
  } else {
    esp3d_log_e("Starting client failed");
    return false;
  }
}

/**
 * Setup and start Access point
 */

bool WiFiConfig::StartAP(bool setupMode) {
  // Sanity check
  if ((WiFi.getMode() == WIFI_STA) || (WiFi.getMode() == WIFI_AP_STA)) {
    if (WiFi.isConnected()) {
      WiFi.disconnect();
    }
  }
  if ((WiFi.getMode() == WIFI_AP) || (WiFi.getMode() == WIFI_AP_STA)) {
    WiFi.softAPdisconnect();
  }
  WiFi.enableAP(true);
  WiFi.enableSTA(false);
  WiFi.mode(WIFI_AP);
  // Set Sleep Mode to none
  WiFi.setSleepMode(WIFI_NONE_SLEEP);

  String SSID = ESP3DSettings::readString(ESP_AP_SSID);
  String password = ESP3DSettings::readString(ESP_AP_PASSWORD);
  // channel
  int8_t channel = ESP3DSettings::readByte(ESP_AP_CHANNEL);
  // IP
  int32_t IP = ESP3DSettings::read_IP(ESP_AP_IP_VALUE);

  IPAddress ip(IP);
  IPAddress gw(0, 0, 0, 0);
  IPAddress mask(DEFAULT_AP_MASK_VALUE);
  esp3d_log("Use: %s / %s / %s", ip.toString().c_str(), ip.toString().c_str(),
            mask.toString().c_str());
  if (!WiFi.softAPConfig(ip, setupMode ? ip : gw, mask)) {
    esp3d_log_e("Set IP to AP failed");
    esp3d_commands.dispatch("Set IP to AP failed", ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  } else {
    esp3d_commands.dispatch(ip.toString().c_str(), ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  }
  _ap_gateway = setupMode ? ip : gw;
  _ap_subnet = mask;

  // Start AP
  if (WiFi.softAP(SSID.c_str(),
                  (password.length() > 0) ? password.c_str() : nullptr,
                  channel)) {
    String stmp = "AP SSID: '" + SSID;
    if (password.length() > 0) {
      stmp += "' is started and protected by password";
    } else {
      stmp += " is started not protected by password";
    }
    if (setupMode) {
      stmp += " (setup mode)";
    }
    esp3d_commands.dispatch(stmp.c_str(), ESP3DClientType::all_clients, no_id,
                            ESP3DMessageType::unique, ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
    esp3d_log("%s", stmp.c_str());
    return true;
  } else {
    esp3d_commands.dispatch("Starting AP failed", ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
    esp3d_log_e("Starting AP failed");
    return false;
  }
}

bool WiFiConfig::started() { return (WiFi.getMode() != WIFI_OFF); }

/**
 * begin WiFi setup
 */
bool WiFiConfig::begin(int8_t& espMode) {
  bool res = false;
  end();
  _inStaFallback = false;
  _retryScanRunning = false;
  esp3d_log("Starting Wifi Config");
  if (ESP3DSettings::isVerboseBoot()) {
    esp3d_commands.dispatch("Starting WiFi", ESP3DClientType::all_clients,
                            no_id, ESP3DMessageType::unique,
                            ESP3DClientType::system,
                            ESP3DAuthenticationLevel::admin);
  }
  int8_t wifiMode = espMode;
  if (wifiMode == ESP_WIFI_AP || wifiMode == ESP_AP_SETUP) {
    esp3d_log("Starting AP mode");
    res = StartAP(wifiMode == ESP_AP_SETUP);
  } else if (wifiMode == ESP_WIFI_STA) {
    esp3d_log("Starting STA");
    res = StartSTA();
    // AP is backup mode
    if (!res) {
      if (ESP3DSettings::isVerboseBoot()) {
        esp3d_commands.dispatch(
            "Starting fallback mode", ESP3DClientType::all_clients, no_id,
            ESP3DMessageType::unique, ESP3DClientType::system,
            ESP3DAuthenticationLevel::admin);
      }
      espMode = ESP3DSettings::readByte(ESP_STA_FALLBACK_MODE);
      NetConfig::setMode(espMode);
      if (espMode == ESP_AP_SETUP) {
         if (ESP3DSettings::isVerboseBoot()) {
            esp3d_commands.dispatch("Fallback mode is AP Setup", ESP3DClientType::all_clients, no_id,
                                    ESP3DMessageType::unique, ESP3DClientType::system,
                                    ESP3DAuthenticationLevel::admin);
          }
        esp3d_log("Starting AP mode in setup mode");
        res = StartAP(true);
        _inStaFallback = res;
        _lastRetry = millis();
        if (res && ESP3DSettings::readByte(ESP_STA_FALLBACK_RETRY) ==
                       (uint8_t)ESP3DState::on) {
          esp3d_commands.dispatch("Waiting for STA network",
                                  ESP3DClientType::all_clients, no_id,
                                  ESP3DMessageType::unique,
                                  ESP3DClientType::system,
                                  ESP3DAuthenticationLevel::admin);
        }
      } else {
        // let setup to handle the change
         if (ESP3DSettings::isVerboseBoot()) {
          esp3d_commands.dispatch("Fallback mode is not WiFi", ESP3DClientType::all_clients, no_id,
                                  ESP3DMessageType::unique, ESP3DClientType::system,
                                  ESP3DAuthenticationLevel::admin);
        }
        res = true;
      }
    }
  }
  return res;
}

/**
 * End WiFi
 */

void WiFiConfig::end() {
  // Sanity check
  if ((WiFi.getMode() == WIFI_STA) || (WiFi.getMode() == WIFI_AP_STA)) {
    if (WiFi.isConnected()) {
      WiFi.disconnect(true);
    }
  }
  if ((WiFi.getMode() == WIFI_AP) || (WiFi.getMode() == WIFI_AP_STA)) {
    if (WiFi.isConnected()) {
      WiFi.softAPdisconnect(true);
    }
  }
  WiFi.mode(WIFI_OFF);
}

/**
 * Handle not critical actions that must be done in sync environement
 */

void WiFiConfig::handle() {
  if (_inStaFallback) {
    handleFallbackRetry();
    if (_retryScanRunning || !_inStaFallback) {
      return;
    }
  }
  // to avoid mixed mode
  if (WiFi.getMode() == WIFI_AP_STA) {
    if (WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
      WiFi.enableSTA(false);
    }
  }
}

/**
 * While the setup AP runs as STA fallback, look for the STA network now and
 * then and restart the network when it is visible again. Only when enabled,
 * and only while no client uses the setup AP, because scanning changes
 * channels and would disturb that client.
 */
void WiFiConfig::handleFallbackRetry() {
  if (_retryScanRunning) {
    int16_t count = WiFi.scanComplete();
    if (count == WIFI_SCAN_RUNNING) {
      return;
    }
    _retryScanRunning = false;
    _lastRetry = millis();
    bool found = false;
    if (count > 0) {
      String SSID = ESP3DSettings::readString(ESP_STA_SSID);
      for (int16_t i = 0; i < count && !found; i++) {
        found = (WiFi.SSID(i) == SSID);
      }
    }
    WiFi.scanDelete();
    if (found) {
      esp3d_log("STA network is back, leaving setup mode");
      esp3d_commands.dispatch("STA network found, reconnecting",
                              ESP3DClientType::all_clients, no_id,
                              ESP3DMessageType::unique, ESP3DClientType::system,
                              ESP3DAuthenticationLevel::admin);
      // Falls back to setup mode again if the connection fails
      NetConfig::begin();
    }
    return;
  }
  if (ESP3DSettings::readByte(ESP_STA_FALLBACK_RETRY) !=
          (uint8_t)ESP3DState::on ||
      ESP3DSettings::readByte(ESP_RADIO_MODE) != ESP_WIFI_STA) {
    return;
  }
  if (millis() - _lastRetry < STA_FALLBACK_RETRY_INTERVAL) {
    return;
  }
  _lastRetry = millis();
  if (WiFi.softAPgetStationNum() > 0) {
    return;
  }
  esp3d_log("Looking for the STA network");
  if (WiFi.scanNetworks(true) == WIFI_SCAN_RUNNING) {
    _retryScanRunning = true;
  }
}

const char* WiFiConfig::getSleepModeString() {
  WiFiSleepType_t ps_type = WiFi.getSleepMode();
  if (ps_type == WIFI_NONE_SLEEP) {
    return "none";
  } else if (ps_type == WIFI_LIGHT_SLEEP) {
    return "light";
  } else if (ps_type == WIFI_MODEM_SLEEP) {
    return "modem";
  } else {
    return "unknown";
  }
}

const char* WiFiConfig::getPHYModeString(uint8_t wifimode) {
  (void)wifimode;
  WiFiPhyMode_t PhyMode = WiFi.getPhyMode();
  if (PhyMode == (WIFI_PHY_MODE_11G)) {
    return "11g";
  } else if (PhyMode == (WIFI_PHY_MODE_11B)) {
    return "11b";
  } else if (PhyMode == (WIFI_PHY_MODE_11N)) {
    return "11n";
  } else {
    return "unknown";
  }
}

bool WiFiConfig::is_AP_visible() {
  struct softap_config apconfig;
  wifi_softap_get_config(&apconfig);
  return (apconfig.ssid_hidden == 0);
}

const char* WiFiConfig::AP_SSID() {
  static String ssid;
  struct softap_config apconfig;
  wifi_softap_get_config(&apconfig);
  ssid = (const char*)apconfig.ssid;
  return ssid.c_str();
}

const char* WiFiConfig::AP_Auth_String() {
  uint8_t mode = 0;
  struct softap_config apconfig;
  wifi_softap_get_config(&apconfig);
  mode = apconfig.authmode;
  if (mode == AUTH_OPEN) {
    return "none";
  } else if (mode == AUTH_WEP) {
    return "WEP";
  } else if (mode == AUTH_WPA_PSK) {
    return "WPA";
  } else if (mode == AUTH_WPA2_PSK) {
    return "WPA2";
  } else {
    return "WPA/WPA2";
  }
}

const char* WiFiConfig::AP_Gateway_String() {
  static String tmp;
  struct ip_info ip_AP;
  if (!wifi_get_ip_info(SOFTAP_IF, &ip_AP)) {
    esp3d_log_e("Error getting gateway ip");
  }
  tmp = IPAddress(ip_AP.gw).toString();
  return tmp.c_str();
}

const char* WiFiConfig::AP_Mask_String() {
  static String tmp;
  struct ip_info ip_AP;
  if (!wifi_get_ip_info(SOFTAP_IF, &ip_AP)) {
    esp3d_log_e("Error getting mask ip");
  }
  tmp = IPAddress(ip_AP.netmask).toString();
  return tmp.c_str();
}

const char* WiFiConfig::getConnectedSTA(uint8_t* totalcount, bool reset) {
  static uint8_t count = 0;
  static uint8_t current = 0;
  static String data;
  data = "";

  static struct station_info* station;
  if (current > count) {
    current = 0;
    count = 0;
  }
  if (reset) {
    count = 0;
  }
  if (count == 0) {
    current = 0;
    station = wifi_softap_get_station_info();
    struct station_info* station_tmp = station;
    while (station) {
      // go next record
      count++;
      station = STAILQ_NEXT(station, next);
    }
    station = station_tmp;
  }
  if ((count > 0) && station) {
    data = IPAddress((const uint8_t*)&station->ip).toString();
    data += "(";
    data += NetConfig::mac2str(station->bssid);
    data += ")";
    current++;
    station = STAILQ_NEXT(station, next);
    if ((current == count) || !station) {
      wifi_softap_free_station_info();
    }
  }
  if (totalcount) {
    *totalcount = count;
  }
  return data.c_str();
}

