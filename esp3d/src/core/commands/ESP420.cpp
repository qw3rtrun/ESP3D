/*
 ESP420.cpp - ESP3D command class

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
#include "../esp3d_string.h"

#include "../../modules/serial/serial_service.h"
#include "../../modules/network/netconfig.h"
#include "../../modules/wifi/wificonfig.h"
#include "../../modules/http/http_server.h"
#include "../../modules/telnet/telnet_server.h"
#include "../../modules/websocket/websocket_server.h"
#define COMMAND_ID 420
#include "../../modules/authentication/authentication_service.h"
#include "../../modules/mDNS/mDNS.h"




// Get ESP current status
// output is JSON or plain text according parameter
//[ESP420]json=<no>
void ESP3DCommands::ESP420(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  ESP3DRequest requestId = msg->request_id;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  bool json = hasTag(msg, cmd_params_pos, "json");
  bool addPreTag = hasTag(msg, cmd_params_pos, "addPreTag");
  String tmpstr;
  if (msg->authentication_level == ESP3DAuthenticationLevel::guest) {
    dispatchAuthenticationError(msg, COMMAND_ID, json);
    return;
  }
  if (json) {
    tmpstr = "{\"cmd\":\"420\",\"status\":\"ok\",\"data\":[";

  } else {
    if (addPreTag) {
      tmpstr = "<pre>\n";
    } else {
      tmpstr = "Configuration:\n";
    }
  }
  msg->type = ESP3DMessageType::head;
  if (!dispatch(msg, tmpstr.c_str())) {
    esp3d_log_e("Error sending response to clients");
    return;
  }
  // First entry

  // Chip ID
  tmpstr = ESP3DHal::getChipID();
  if (!dispatchIdValue(json, "chip id", tmpstr.c_str(), target, requestId,
                       true)) {
    return;
  }

  // CPU Freq
  tmpstr = String(ESP.getCpuFreqMHz());
  tmpstr += "Mhz";
  if (!dispatchIdValue(json, "CPU Freq", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // CPU Temp
  if (ESP3DHal::has_temperature_sensor()) {
    tmpstr = String(ESP3DHal::temperature(), 1);
    tmpstr += "C";
    if (!dispatchIdValue(json, "CPU Temp", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }
  }

  // Free Memory
  tmpstr = esp3d_string::formatBytes(ESP.getFreeHeap());

  if (!dispatchIdValue(json, "free mem", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // FW architecture
  tmpstr = ESP3DSettings::TargetBoard();
  if (!dispatchIdValue(json, "FW arch", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // SDK Version
  tmpstr = ESP.getSdkVersion();

  if (!dispatchIdValue(json, "SDK", tmpstr.c_str(), target, requestId, false)) {
    return;
  }

  // Arduino Version
  tmpstr = ESP3DHal::arduinoVersion();
  if (!dispatchIdValue(json, "Arduino", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // Log output and level
#if defined(ESP_LOG_FEATURE)
#if ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL0
  tmpstr = "serial0/";
#elif ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL1
  tmpstr = "serial1/";
#elif ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL2
  tmpstr = "serial2/";
#elif ESP_LOG_FEATURE == LOG_OUTPUT_TELNET
  tmpstr = "telnet/";
#elif ESP_LOG_FEATURE == LOG_OUTPUT_WEBSOCKET
  tmpstr = "websocket/";
#elif ESP_LOG_FEATURE == LOG_OUTPUT_USB_CDC
  tmpstr = "usb_cdc/";
#else
  tmpstr = "unknown/";
#endif
#if ESP3D_LOG_LEVEL == LOG_LEVEL_VERBOSE
  tmpstr += "verbose";
#elif ESP3D_LOG_LEVEL == LOG_LEVEL_DEBUG
  tmpstr += "debug";
#elif ESP3D_LOG_LEVEL == LOG_LEVEL_ERROR
  tmpstr += "error";
#else
  tmpstr += "none";
#endif
#else
  tmpstr = "none";
#endif  // ESP_LOG_FEATURE
  if (!dispatchIdValue(json, "log", tmpstr.c_str(), target, requestId, false)) {
    return;
  }

  // Flash size
  tmpstr = esp3d_string::formatBytes(ESP.getFlashChipSize());
  if (!dispatchIdValue(json, "flash size", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // update space
  tmpstr = esp3d_string::formatBytes(ESP3DHal::maxUpdateSize());
  if (!dispatchIdValue(json, "size for update", tmpstr.c_str(), target,
                       requestId, false)) {
    return;
  }



  if (esp3d_commands.getOutputClient() == ESP3DClientType::serial) {
    // baud rate
    tmpstr = String(esp3d_serial_service.baudRate());
    if (!dispatchIdValue(json, "baud", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }
  }

  if (WiFi.getMode() != WIFI_OFF) {
    // sleep mode
    tmpstr = WiFiConfig::getSleepModeString();
    if (!dispatchIdValue(json, "sleep mode", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }
  }
  // Wifi enabled
  tmpstr = (WiFi.getMode() == WIFI_OFF) ? "OFF" : "ON";
  if (!dispatchIdValue(json, "wifi", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // Hostname
  tmpstr = NetConfig::hostname();
  if (!dispatchIdValue(json, "hostname", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // MDNS enabled
  tmpstr = esp3d_mDNS.started() ? "ON" : "OFF";
  if (!dispatchIdValue(json, "MDNS", tmpstr.c_str(), target, requestId, false)) {
    return;
  }

  if (HTTP_Server::started()) {
    // http port
    tmpstr = String(HTTP_Server::port());
    if (!dispatchIdValue(json, "HTTP port", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }
  }
  if (telnet_server.started()) {
    // telnet port
    tmpstr = String(telnet_server.port());
    if (!dispatchIdValue(json, "Telnet port", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }
  }

  if (telnet_server.isConnected()) {
    // telnet client IP
    tmpstr = telnet_server.clientIPAddress();
    if (!dispatchIdValue(json, "Telnet Client", tmpstr.c_str(), target,
                         requestId, false)) {
      return;
    }
  }

  if (raw_telnet_server.started()) {
    // raw telnet port
    tmpstr = String(raw_telnet_server.port());
    if (!dispatchIdValue(json, "Raw telnet port", tmpstr.c_str(), target,
                         requestId, false)) {
      return;
    }
  }

  if (raw_telnet_server.isConnected()) {
    // raw telnet client IP
    tmpstr = raw_telnet_server.clientIPAddress();
    if (!dispatchIdValue(json, "Raw telnet Client", tmpstr.c_str(), target,
                         requestId, false)) {
      return;
    }
  }
  if (websocket_data_server.started()) {
    // websocket port
    tmpstr = String(websocket_data_server.port());
    if (!dispatchIdValue(json, "Websocket port", tmpstr.c_str(), target,
                         requestId, false)) {
      return;
    }
  }


  if (WiFi.getMode() != WIFI_OFF) {
    // WiFi Mode
    tmpstr = (WiFi.getMode() == WIFI_STA)      ? "sta"
             : (WiFi.getMode() == WIFI_AP)     ? "ap"
             : (WiFi.getMode() == WIFI_AP_STA) ? "mixed"
                                               : "unknown";
    if (!dispatchIdValue(json, "wifi mode", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }
    // WiFi mac
    tmpstr = (WiFi.getMode() == WIFI_STA)  ? WiFi.macAddress()
             : (WiFi.getMode() == WIFI_AP) ? WiFi.softAPmacAddress()
             : (WiFi.getMode() == WIFI_AP_STA)
                 ? WiFi.macAddress() + "/" + WiFi.softAPmacAddress()
                 : "unknown";
    if (!dispatchIdValue(json, "mac", tmpstr.c_str(), target, requestId,
                         false)) {
      return;
    }

    // WiFi Station
    if (WiFi.getMode() == WIFI_STA) {
      // Connected to SSID
      tmpstr = (WiFi.isConnected()) ? WiFi.SSID() : "";
      if (!dispatchIdValue(json, "SSID", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      if (WiFi.isConnected()) {  // in case query come from serial
        // Signal strength
        tmpstr = WiFiConfig::getSignal(WiFi.RSSI(), false);
        tmpstr += "%";
        if (!dispatchIdValue(json, "signal", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
        // Phy Mode
        tmpstr = WiFiConfig::getPHYModeString(WIFI_STA);
        if (!dispatchIdValue(json, "phy mode", tmpstr.c_str(), target,
                             requestId, false)) {
          return;
        }
        // Channel
        tmpstr = String(WiFi.channel());
        if (!dispatchIdValue(json, "channel", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
        // IP Mode
        tmpstr = (NetConfig::isIPModeDHCP(ESP_WIFI_STA)) ? "dhcp" : "static";
        if (!dispatchIdValue(json, "ip mode", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
        // IP value
        tmpstr = WiFi.localIP().toString();
        if (!dispatchIdValue(json, "ip", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
        // Gateway value
        tmpstr = WiFi.gatewayIP().toString();
        if (!dispatchIdValue(json, "gw", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
        // Mask value
        tmpstr = WiFi.subnetMask().toString();
        if (!dispatchIdValue(json, "msk", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
        // DNS value
        tmpstr = WiFi.dnsIP().toString();
        if (!dispatchIdValue(json, "DNS", tmpstr.c_str(), target, requestId,
                             false)) {
          return;
        }
      }
      // Disabled Mode
      tmpstr = "OFF";
      if (!dispatchIdValue(json, "ap", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      // Disabled Mode
      tmpstr = WiFi.softAPmacAddress();
      if (!dispatchIdValue(json, "mac", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
    } else if (WiFi.getMode() == WIFI_AP) {
      // AP SSID
      tmpstr = WiFiConfig::AP_SSID();
      if (!dispatchIdValue(json, "SSID", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      // AP Visibility
      tmpstr = (WiFiConfig::is_AP_visible()) ? "yes" : "no";
      if (!dispatchIdValue(json, "visible", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      // AP Authentication
      tmpstr = WiFiConfig::AP_Auth_String();
      if (!dispatchIdValue(json, "authentication", tmpstr.c_str(), target,
                           requestId, false)) {
        return;
      }
      // DHCP Server
      tmpstr = (NetConfig::isDHCPServer(ESP_WIFI_AP)) ? "ON" : "OFF";
      if (!dispatchIdValue(json, "DHCP Server", tmpstr.c_str(), target,
                           requestId, false)) {
        return;
      }
      // IP Value
      tmpstr = WiFi.softAPIP().toString();
      if (!dispatchIdValue(json, "ip", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      // Gateway Value
      tmpstr = WiFiConfig::AP_Gateway_String();
      if (!dispatchIdValue(json, "gw", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      // Mask Value
      tmpstr = WiFiConfig::AP_Mask_String();
      if (!dispatchIdValue(json, "msk", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      // Connected clients
      const char* entry = NULL;
      uint8_t nb = 0;
      entry = WiFiConfig::getConnectedSTA(&nb, true);

      tmpstr = String(nb);
      if (!dispatchIdValue(json, "clients", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
      for (uint8_t i = 0; i < nb; i++) {
        // Client
        tmpstr = entry;
        String label = "# " + String(i);
        if (!dispatchIdValue(json, label.c_str(), tmpstr.c_str(), target,
                             requestId, false)) {
          return;
        }
        entry = WiFiConfig::getConnectedSTA();
      }

      // Disabled Mode
      tmpstr = "OFF";
      if (!dispatchIdValue(json, "sta", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }

       tmpstr = WiFi.macAddress();
       if (!dispatchIdValue(json, "mac", tmpstr.c_str(), target, requestId,
                           false)) {
        return;
      }
    }
  }


  // serial enabled
  if (esp3d_serial_service.started()) {
    tmpstr = "ON (UART";
    tmpstr += esp3d_serial_service.serialIndex();
    tmpstr += ")";
  } else {
    tmpstr = "OFF";
  }
  if (!dispatchIdValue(json, "serial", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // authentication enabled
  tmpstr = "ON";
  if (!dispatchIdValue(json, "authentication", tmpstr.c_str(), target,
                       requestId, false)) {
    return;
  }


// Serial mode

  // Target Firmware
  tmpstr = ESP3DSettings::GetFirmwareTargetShortName();
  if (!dispatchIdValue(json, "targetfw", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // FW version

  tmpstr = "";
#if defined(SHORT_BUILD_VERSION)
  tmpstr += SHORT_BUILD_VERSION "-";
#endif  // SHORT_BUILD_VERSION
  tmpstr += FW_VERSION;

  if (!dispatchIdValue(json, "FW ver", tmpstr.c_str(), target, requestId,
                       false)) {
    return;
  }

  // end of list
  if (json) {
    if (!dispatch("]}", target, requestId, ESP3DMessageType::tail)) {
      esp3d_log_e("Error sending answer to clients");
    }
  } else {
    {
      if (addPreTag) {
        tmpstr = "</pre>\n";
      } else {
        tmpstr = "ok\n";
      }
      if (!dispatch(tmpstr.c_str(), target, requestId,
                    ESP3DMessageType::tail)) {
        esp3d_log_e("Error sending answer to clients");
      }
    }
  }
}
