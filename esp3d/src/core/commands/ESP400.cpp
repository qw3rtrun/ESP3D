/*
 ESP400.cpp - ESP3D command class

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
#define COMMAND_ID 400

const char* YesNoLabels[] = {"no", "yes"};
const char* YesNoValues[] = {"0", "1"};
const char* RadioModeLabels[] = {"none", "sta", "ap", "setup"};
const char* RadioModeValues[] = {"0", "1", "2", "5"};
const char* FallbackLabels[] = {"none", "setup"};
const char* FallbackValues[] = {"0", "5"};
const char* IpModeLabels[] = {"static", "dhcp"};
const char* IpModeValues[] = {"0", "1"};
const char* SupportedApChannelsStr[] = {"1", "2", "3",  "4",  "5",  "6",  "7",
                                        "8", "9", "10", "11", "12", "13", "14"};
// same order as SupportedBaudList
const char* SupportedBaudListStr[] = {
    "300",    "1200",   "2400",   "4800",    "9600",    "19200",
    "38400",  "57600",  "74880",  "115200",  "230400",  "250000",
    "460800", "500000", "921600", "1000000", "1500000", "2000000"};
const char* SerialPinsLabels[] = {"TX GPIO1 RX GPIO3", "TX GPIO15 RX GPIO13",
                                  "TX GPIO2 RX GPIO3"};
const char* SerialPinsValues[] = {"0", "1", "2"};

// Get full ESP3D settings
//[ESP400]<pwd=admin>
void ESP3DCommands::ESP400(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  ESP3DRequest requestId = msg->request_id;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  bool json = hasTag(msg, cmd_params_pos, "json");
  String tmpstr;
  if (msg->authentication_level == ESP3DAuthenticationLevel::guest) {
    msg->authentication_level = ESP3DAuthenticationLevel::not_authenticated;
    dispatchAuthenticationError(msg, COMMAND_ID, json);
    return;
  }
  if (json) {
    tmpstr = "{\"cmd\":\"400\",\"status\":\"ok\",\"data\":[";

  } else {
    tmpstr = "Settings:\n";
  }
  msg->type = ESP3DMessageType::head;
  if (!dispatch(msg, tmpstr.c_str())) {
    esp3d_log_e("Error sending response to clients");
    return;
  }

  // Hostname network/network
  dispatchSetting(json, "network/network", ESP_HOSTNAME, "hostname", NULL, NULL,
                  32, 1, 1, -1, NULL, true, target, requestId, true);

  // radio mode network/network
  dispatchSetting(json, "network/network", ESP_RADIO_MODE, "radio mode",
                  RadioModeValues, RadioModeLabels,
                  sizeof(RadioModeValues) / sizeof(char*), -1, -1, -1, NULL,
                  true, target, requestId);

  // Radio State at Boot
  dispatchSetting(json, "network/network", ESP_BOOT_RADIO_STATE, "radio_boot",
                  YesNoValues, YesNoLabels, sizeof(YesNoValues) / sizeof(char*),
                  -1, -1, -1, NULL, true, target, requestId);
  // STA SSID network/sta
  dispatchSetting(json, "network/sta", ESP_STA_SSID, "SSID", nullptr, nullptr,
                  32, 1, 1, -1, nullptr, true, target, requestId);

  // STA Password network/sta
  dispatchSetting(json, "network/sta", ESP_STA_PASSWORD, "pwd", nullptr,
                  nullptr, 64, 8, 0, -1, nullptr, true, target, requestId);

  // STA IP mode
  dispatchSetting(json, "network/sta", ESP_STA_IP_MODE, "ip mode", IpModeValues,
                  IpModeLabels, sizeof(IpModeLabels) / sizeof(char*), -1, -1,
                  -1, nullptr, true, target, requestId);
  // STA static IP
  dispatchSetting(json, "network/sta", ESP_STA_IP_VALUE, "ip", nullptr, nullptr,
                  -1, -1, -1, -1, nullptr, true, target, requestId);

  // STA static Gateway
  dispatchSetting(json, "network/sta", ESP_STA_GATEWAY_VALUE, "gw", nullptr,
                  nullptr, -1, -1, -1, -1, nullptr, true, target, requestId);
  // STA static Mask
  dispatchSetting(json, "network/sta", ESP_STA_MASK_VALUE, "msk", nullptr,
                  nullptr, -1, -1, -1, -1, nullptr, true, target, requestId);
  // STA static DNS
  dispatchSetting(json, "network/sta", ESP_STA_DNS_VALUE, "DNS", nullptr,
                  nullptr, -1, -1, -1, -1, nullptr, true, target, requestId);

  // Sta fallback mode
  dispatchSetting(json, "network/sta", ESP_STA_FALLBACK_MODE,
                  "sta fallback mode", FallbackValues, FallbackLabels,
                  sizeof(FallbackValues) / sizeof(char*), -1, -1, -1, nullptr,
                  true, target, requestId);
  // Rejoin the STA network from the setup fallback when it is back
  dispatchSetting(json, "network/sta", ESP_STA_FALLBACK_RETRY,
                  "sta fallback retry", YesNoValues, YesNoLabels,
                  sizeof(YesNoValues) / sizeof(char*), -1, -1, -1, nullptr,
                  true, target, requestId);
  // AP SSID network/ap
  dispatchSetting(json, "network/ap", ESP_AP_SSID, "SSID", nullptr, nullptr, 32,
                  1, 1, -1, nullptr, true, target, requestId);

  // AP password
  dispatchSetting(json, "network/ap", ESP_AP_PASSWORD, "pwd", nullptr, nullptr,
                  64, 8, 0, -1, nullptr, true, target, requestId);
  // AP static IP
  dispatchSetting(json, "network/ap", ESP_AP_IP_VALUE, "ip", nullptr, nullptr,
                  -1, -1, -1, -1, nullptr, true, target, requestId);

  // AP Channel
  dispatchSetting(json, "network/ap", ESP_AP_CHANNEL, "channel",
                  SupportedApChannelsStr, SupportedApChannelsStr,
                  sizeof(SupportedApChannelsStr) / sizeof(char*), -1, -1, -1,
                  nullptr, true, target, requestId);

  // Admin password
  dispatchSetting(json, "security/security", ESP_ADMIN_PWD, "adm pwd", nullptr,
                  nullptr, 20, 0, -1, -1, nullptr, true, target, requestId);
  // User password
  dispatchSetting(json, "security/security", ESP_USER_PWD, "user pwd", nullptr,
                  nullptr, 20, 0, -1, -1, nullptr, true, target, requestId);

  // session timeout
  dispatchSetting(json, "security/security", ESP_SESSION_TIMEOUT,
                  "session timeout", nullptr, nullptr, 255, 0, -1, -1, nullptr,
                  true, target, requestId);

  // HTTP On service/http
  dispatchSetting(json, "service/http", ESP_HTTP_ON, "enable", YesNoValues,
                  YesNoLabels, sizeof(YesNoValues) / sizeof(char*), -1, -1, -1,
                  nullptr, true, target, requestId);
  // HTTP port
  dispatchSetting(json, "service/http", ESP_HTTP_PORT, "port", nullptr, nullptr,
                  65535, 1, -1, -1, nullptr, true, target, requestId);

  // TELNET On service/telnet
  dispatchSetting(json, "service/telnetp", ESP_TELNET_ON, "enable", YesNoValues,
                  YesNoLabels, sizeof(YesNoValues) / sizeof(char*), -1, -1, -1,
                  nullptr, true, target, requestId);

  // TELNET Port
  dispatchSetting(json, "service/telnetp", ESP_TELNET_PORT, "port", nullptr,
                  nullptr, 65535, 1, -1, -1, nullptr, true, target, requestId);

  // Websocket On service
  dispatchSetting(json, "service/websocketp", ESP_WEBSOCKET_ON, "enable",
                  YesNoValues, YesNoLabels, sizeof(YesNoValues) / sizeof(char*),
                  -1, -1, -1, nullptr, true, target, requestId);

  // Websocket Port
  dispatchSetting(json, "service/websocketp", ESP_WEBSOCKET_PORT, "port",
                  nullptr, nullptr, 65535, 1, -1, -1, nullptr, true, target,
                  requestId);

  // UART: applied at once, no restart
  if (SupportedBaudListSize != sizeof(SupportedBaudListStr) / sizeof(char*)) {
    esp3d_log_e("Baud rate labels out of sync");
  }
  dispatchSetting(json, "uart/uart", ESP_BAUD_RATE, "baud",
                  SupportedBaudListStr, SupportedBaudListStr,
                  sizeof(SupportedBaudListStr) / sizeof(char*), -1, -1, -1,
                  nullptr, false, target, requestId);
  static String framingValues[SupportedSerialFramingsMax];
  static const char* framingValuesPtr[SupportedSerialFramingsMax];
  static const char* framingLabelsPtr[SupportedSerialFramingsMax];
  for (size_t i = 0; i < SupportedSerialFramingsSize; i++) {
    framingValues[i] = String(SupportedSerialFramings[i].config);
    framingValuesPtr[i] = framingValues[i].c_str();
    framingLabelsPtr[i] = SupportedSerialFramings[i].label;
  }
  dispatchSetting(json, "uart/uart", ESP_SERIAL_CONFIG, "framing",
                  framingValuesPtr, framingLabelsPtr,
                  SupportedSerialFramingsSize, -1, -1, -1, nullptr, false,
                  target, requestId);
  dispatchSetting(json, "uart/uart", ESP_SERIAL_PINS, "pins", SerialPinsValues,
                  SerialPinsLabels, sizeof(SerialPinsValues) / sizeof(char*),
                  -1, -1, -1, nullptr, false, target, requestId);

  if (json) {
    if (!dispatch("]}", target, requestId, ESP3DMessageType::tail)) {
      esp3d_log_e("Error sending response to clients");
    }
  } else {
    if (!dispatch("ok\n", target, requestId, ESP3DMessageType::tail)) {
      esp3d_log_e("Error sending response to clients");
    }
  }
}
