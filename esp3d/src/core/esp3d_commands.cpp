/*
  commands.cpp - ESP3D commands class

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
#include "esp3d_commands.h"

#include "../include/esp3d_config.h"
#include "esp3d.h"
#include "esp3d_settings.h"

#if defined(ESP_LOG_FEATURE)
const char *const esp3dclientstr[] = {
    "no_client",     "serial",        "usb_serial",      "stream",
    "telnet",        "http",          "webui_websocket", "websocket",
    "rendering",     "bluetooth",     "socket_serial",   "echo_serial",
    "serial_bridge", "remote_screen", "mks_serial",      "lua_script",
    "usb_cdc",       "raw_telnet",    "command",         "system",
    "all_clients"};
static_assert(sizeof(esp3dclientstr) / sizeof(esp3dclientstr[0]) ==
                  static_cast<uint8_t>(ESP3DClientType::all_clients) + 1,
              "esp3dclientstr out of sync with ESP3DClientType");
#define GETCLIENTSTR(id)                                         \
  static_cast<uint8_t>(id) <=                                    \
          static_cast<uint8_t>(ESP3DClientType::all_clients)     \
      ? esp3dclientstr[static_cast<uint8_t>(id)]                 \
      : "Out of index"

const char *const esp3dmsgstr[] = {"head", "core", "tail", "unique",
                                   "realtimecmd"};
static_assert(sizeof(esp3dmsgstr) / sizeof(esp3dmsgstr[0]) ==
                  static_cast<uint8_t>(ESP3DMessageType::realtimecmd) + 1,
              "esp3dmsgstr out of sync with ESP3DMessageType");
#define GETMSGTYPESTR(id)                                         \
  static_cast<uint8_t>(id) <=                                     \
          static_cast<uint8_t>(ESP3DMessageType::realtimecmd)     \
      ? esp3dmsgstr[static_cast<uint8_t>(id)]                     \
      : "Out of index"

#endif  // defined(ESP_LOG_FEATURE)


#include "../modules/serial/serial_service.h"

#include "../modules/telnet/telnet_server.h"

#include "../modules/websocket/websocket_server.h"

#include "../modules/http/http_server.h"








ESP3DCommands esp3d_commands;

ESP3DCommands::ESP3DCommands() {
  //Need to sync with setting part
  _output_client = ESP3DClientType::serial;
  _streamSessionTimeout = 0;
  _streamSessionTimeoutLoaded = false;
  for (uint8_t i = 0; i < STREAM_CLIENTS_COUNT; i++) {
    _streamLastActivity[i] = 0;
    _streamLoggedIn[i] = false;
  }
}

ESP3DCommands::~ESP3DCommands() {}

// check if current line is an [ESPXXX] command
bool ESP3DCommands::is_esp_command(uint8_t *sbuf, size_t len) {
  // TODO
  // M117 should be handled here and transfered to [ESP214] if it is an host
  if (len < 5) {
    return false;
  }
  if ((char(sbuf[0]) == '[') && (char(sbuf[1]) == 'E') &&
      (char(sbuf[2]) == 'S') && (char(sbuf[3]) == 'P') &&
      ((char(sbuf[4]) == ']') || (char(sbuf[5]) == ']') ||
       (char(sbuf[6]) == ']') || (char(sbuf[7]) == ']'))) {
    return true;
  }
  // echo command header on some targeted firmware
  if (len >= 14) {
    if ((char(sbuf[0]) == 'e') && (char(sbuf[1]) == 'c') &&
        (char(sbuf[2]) == 'h') && (char(sbuf[3]) == 'o') &&
        (char(sbuf[4]) == ':') && (char(sbuf[5]) == ' ') &&
        (char(sbuf[6]) == '[') && (char(sbuf[7]) == 'E') &&
        (char(sbuf[8]) == 'S') && (char(sbuf[9]) == 'P') &&
        ((char(sbuf[4]) == ']') || (char(sbuf[5]) == ']') ||
         (char(sbuf[6]) == ']') || (char(sbuf[7]) == ']'))) {
      return true;
    }
  }
  return false;
}

const char *ESP3DCommands::format_response(uint cmdID, bool isjson, bool isok,
                                           const char *message) {
  static String res;
  res = "";
  if (!isjson) {
    res += message;
  } else {
    res = "{\"cmd\":\"";
    res += String(cmdID);
    res += "\",\"status\":\"";
    if (isok) {
      res += "ok";
    } else {
      res += "error";
    }
    res += "\",\"data\":";
    if (message[0] != '{') {
      res += "\"";
    }
    res += message;
    if (message[0] != '{') {
      res += "\"";
    }
    res += "}";
  }
  return res.c_str();
}

bool ESP3DCommands::hasTag(ESP3DMessage *msg, uint start, const char *label) {
  if (!msg) {
    esp3d_log_e("no msg for tag %s", label);
    return false;
  }
  String lbl = label;
  // esp3d_log("checking message for tag %s", label);
  uint lenLabel = strlen(label);
  lbl += "=";
  lbl = get_param(msg, start, lbl.c_str());
  if (lbl.length() != 0) {
    // esp3d_log("Label is used with parameter %s", lbl.c_str());
    // make result uppercase
    lbl.toUpperCase();
    return (lbl == "YES" || lbl == "1" || lbl == "TRUE");
  }
  bool prevCharIsEscaped = false;
  bool prevCharIsspace = true;
  // esp3d_log("Checking  label as tag");
  for (uint i = start; i < msg->size; i++) {
    char c = char(msg->data[i]);
    // esp3d_log("%c", c);
    if (c == label[0] && prevCharIsspace) {
      uint p = 0;
      while (i < msg->size && p < lenLabel && c == label[p]) {
        i++;
        p++;
        if (i < msg->size) {
          c = char(msg->data[i]);
          // esp3d_log("%c vs %c", c, char(msg->data[i]));
        }
      }
      if (p == lenLabel) {
        // end of params
        if (i == msg->size || std::isspace(c)) {
          // esp3d_log("label %s found", label);
          return true;
        }
      }
      if (std::isspace(c) && !prevCharIsEscaped) {
        prevCharIsspace = true;
      }
      if (c == '\\') {
        prevCharIsEscaped = true;
      } else {
        prevCharIsEscaped = false;
      }
    }
  }
  // esp3d_log("label %s not found", label);
  return false;
}

const char *ESP3DCommands::get_param(ESP3DMessage *msg, uint start,
                                     const char *label, bool *found) {
  if (!msg) {
    esp3d_log_e("no message");
    return "";
  }
  return get_param((const char *)msg->data, msg->size, start, label, found);
}

const char *ESP3DCommands::get_param(const char *data, uint size, uint start,
                                     const char *label, bool *found) {
  esp3d_log("get_param %s", label);
  int startPos = -1;
  uint lenLabel = strlen(label);
  static String value;
  bool prevCharIsEscaped = false;
  bool prevCharIsspace = true;
  value = "";
  uint startp = start;
  if (found) {
    *found = false;
  }
  while (char(data[startp]) == ' ' && startp < size) {
    startp++;
  }
  for (uint i = startp; i < size; i++) {
    char c = char(data[i]);
    if (c == label[0] && startPos == -1 && prevCharIsspace) {
      uint p = 0;
      while (i < size && p < lenLabel && c == label[p]) {
        i++;
        p++;
        if (i < size) {
          c = char(data[i]);
        }
      }
      if (p == lenLabel) {
        startPos = i;
        if (found) {
          *found = true;
        }
      }
    }
    if (std::isspace(c) && !prevCharIsEscaped) {
      prevCharIsspace = true;
    }
    if (startPos > -1 && i < size) {
      if (c == '\\') {
        prevCharIsEscaped = true;
      }
      if (std::isspace(c) && !prevCharIsEscaped) {
        return value.c_str();
      }

      if (c != '\\') {
        value += c;
        prevCharIsEscaped = false;
      }
    }
  }
  esp3d_log("found *%s*", value.c_str());
  return value.c_str();
}

const char *ESP3DCommands::get_clean_param(ESP3DMessage *msg, uint start) {
  if (!msg) {
    esp3d_log_e("no message");
    return "";
  }
  static String value;
  bool prevCharIsEscaped = false;
  uint startp = start;
  while (char(msg->data[startp]) == ' ' && startp < msg->size) {
    startp++;
  }
  value = "";
  for (uint i = startp; i < msg->size; i++) {
    char c = char(msg->data[i]);
    if (c == '\\') {
      prevCharIsEscaped = true;
    }
    if (std::isspace(c) && !prevCharIsEscaped) {
      esp3d_log("testing *%s*", value.c_str());
      if (value == "json" || value.startsWith("json=") ||
          value.startsWith("pwd=")) {
        esp3d_log("clearing *%s*", value.c_str());
        value = "";
      } else {
        esp3d_log("returning *%s*", value.c_str());
        return value.c_str();
      }
    }
    if (c != '\\') {
      if ((std::isspace(c) && prevCharIsEscaped) || !std::isspace(c)) {
        value += c;
      }
      prevCharIsEscaped = false;
    }
  }
  esp3d_log("testing *%s*", value.c_str());
  // for empty value
  if (value == "json" || value.startsWith("json=") ||
      value.startsWith("pwd=")) {
    esp3d_log("clearing *%s*", value.c_str());
    value = "";
  }
  esp3d_log("returning *%s*", value.c_str());
  return value.c_str();
}

bool ESP3DCommands::has_param(ESP3DMessage *msg, uint start) {
  return strlen(get_clean_param(msg, start)) != 0;
}

void ESP3DCommands::execute_internal_command(int cmd, int cmd_params_pos,
                                             ESP3DMessage *msg) {
  if (!msg) {
    esp3d_log_e("no msg for cmd %d", cmd);
    return;
  }
  String pwd = get_param(msg, cmd_params_pos, "pwd=");
  if (pwd.length() != 0 && (msg->origin == ESP3DClientType::serial ||
                            msg->origin == ESP3DClientType::serial_bridge ||
                            msg->origin == ESP3DClientType::telnet ||
                            msg->origin == ESP3DClientType::websocket ||
                            msg->origin == ESP3DClientType::usb_serial ||
                            msg->origin == ESP3DClientType::usb_cdc ||
                            msg->origin == ESP3DClientType::bluetooth)) {
    ESP3DAuthenticationLevel level =
        AuthenticationService::getAuthenticatedLevel(pwd.c_str(), msg);
    // wrong password: explicit error, the client keeps its current level
    if (level == ESP3DAuthenticationLevel::guest) {
      bool json = hasTag(msg, cmd_params_pos, "json");
      msg->target = msg->origin;
      msg->origin = ESP3DClientType::command;
      if (!dispatchAnswer(msg, cmd, json, true, "Wrong password")) {
        esp3d_log_e("Error sending response to clients");
      }
      return;
    }
    msg->authentication_level = level;
    // update authentication level for current client
    setClientAuthentication(msg->origin, level);
  }

  switch (cmd) {
      // ESP3D Help
    //[ESP0] or [ESP]
    case 0:
      ESP0(cmd_params_pos, msg);
      break;

    // STA SSID
    //[ESP100]<SSID>[pwd=<admin password>]
    case 100:
      ESP100(cmd_params_pos, msg);
      break;
    // STA Password
    //[ESP101]<Password>[pwd=<admin password>]
    case 101:
      ESP101(cmd_params_pos, msg);
      break;
    // Change STA IP mode (DHCP/STATIC)
    //[ESP102]<mode>pwd=<admin password>
    case 102:
      ESP102(cmd_params_pos, msg);
      break;
    // Change STA IP/Mask/GW
    //[ESP103]IP=<IP> MSK=<IP> GW=<IP> pwd=<admin password>
    case 103:
      ESP103(cmd_params_pos, msg);
      break;
    // Set fallback mode which can be BT, WIFI-SETUP, OFF
    //[ESP104]<state>pwd=<admin password>
    case 104:
      ESP104(cmd_params_pos, msg);
      break;
    // AP SSID
    //[ESP105]<SSID>[pwd=<admin password>]
    case 105:
      ESP105(cmd_params_pos, msg);
      break;
    // AP Password
    //[ESP106]<Password>[pwd=<admin password>]
    case 106:
      ESP106(cmd_params_pos, msg);
      break;
    // Change AP IP
    //[ESP107]<IP> pwd=<admin password>
    case 107:
      ESP107(cmd_params_pos, msg);
      break;
    // Change AP channel
    //[ESP108]<channel>pwd=<admin password>
    case 108:
      ESP108(cmd_params_pos, msg);
      break;
    // Rejoin STA network from the setup fallback
    //[ESP109]<state>pwd=<admin password>
    case 109:
      ESP109(cmd_params_pos, msg);
      break;

      // Set radio state at boot which can be BT, WIFI-STA, WIFI-AP, ETH-STA,
      // OFF
      //[ESP110]<state>pwd=<admin password>
    case 110:
      ESP110(cmd_params_pos, msg);
      break;

    // Get current IP
    //[ESP111]
    case 111:
      ESP111(cmd_params_pos, msg);
      break;

    // Get/Set hostname
    //[ESP112]<Hostname> pwd=<admin password>
    case 112:
      ESP112(cmd_params_pos, msg);
      break;
    // Get/Set boot Network (WiFi/BT/Ethernet) state which can be ON, OFF
    //[ESP114]<state>pwd=<admin password>
    case 114:
      ESP114(cmd_params_pos, msg);
      break;
      // Get/Set immediate Network (WiFi/BT/Ethernet) state which can be ON, OFF
      //[ESP115]<state>pwd=<admin password>
    case 115:
      ESP115(cmd_params_pos, msg);
      break;


    // Set HTTP state which can be ON, OFF
    //[ESP120]<state>pwd=<admin password>
    case 120:
      ESP120(cmd_params_pos, msg);
      break;
    // Set HTTP port
    //[ESP121]<port>pwd=<admin password>
    case 121:
      ESP121(cmd_params_pos, msg);
      break;
    // Set TELNET state which can be ON, OFF
    //[ESP130]<state>pwd=<admin password>
    case 130:
      ESP130(cmd_params_pos, msg);
      break;
    // Set TELNET port
    //[ESP131]<port>pwd=<admin password>
    case 131:
      ESP131(cmd_params_pos, msg);
      break;
    // Set RAW TELNET state which can be ON, OFF, CLOSE
    //[ESP132]<state>pwd=<admin password>
    case 132:
      ESP132(cmd_params_pos, msg);
      break;
    // Set RAW TELNET port
    //[ESP133]<port>pwd=<admin password>
    case 133:
      ESP133(cmd_params_pos, msg);
      break;
        // Get/Set display/set boot delay in ms / Verbose boot
        //[ESP150]<delay=time in
        // milliseconds><verbose=YES/NO>pwd=<admin password>
    case 150:
      ESP150(cmd_params_pos, msg);
      break;
    // Set WebSocket state which can be ON, OFF
    //[ESP160]<state>pwd=<admin password>
    case 160:
      ESP160(cmd_params_pos, msg);
      break;
    // Set WebSocket port
    //[ESP161]<port>pwd=<admin password>
    case 161:
      ESP161(cmd_params_pos, msg);
      break;
    // Show pins
    //[ESP220][pwd=<user password>]
    case 220:
      ESP220(cmd_params_pos, msg);
      break;
    // Delay command
    //[ESP290]<delay in ms>[pwd=<user password>]
    case 290:
      ESP290(cmd_params_pos, msg);
      break;

    // Get full ESP3D settings
    //[ESP400]<pwd=admin>
    case 400:
      ESP400(cmd_params_pos, msg);
      break;
    // Set EEPROM setting
    //[ESP401]P=<position> T=<type> V=<value> pwd=<user/admin password>
    case 401:
      ESP401(cmd_params_pos, msg);
      break;
    // Get available AP list (limited to 30)
    // msg is JSON or plain text according parameter
    //[ESP410]<plain>
    case 410:
      ESP410(cmd_params_pos, msg);
      break;
    // Get ESP current status
    // msg is JSON or plain text according parameter
    //[ESP420]<plain>
    case 420:
      ESP420(cmd_params_pos, msg);
      break;
    // Set ESP State
    // cmd are RESTART / RESET
    //[ESP444]<cmd><pwd=admin>
    case 444:
      ESP444(cmd_params_pos, msg);
      break;
    // Get ESP3D list
    //[ESP450] pwd=<admin/user password>
    case 450:
      ESP450(cmd_params_pos, msg);
      break;
      // Get current authentication  level
      //[ESP500] json=<no> pwd=<admin password>
    case 500:
      ESP500(cmd_params_pos, msg);
      break;
      // set/display session time out
      //[ESP510]<password> json=<no> pwd=<admin password>
    case 510:
      ESP510(cmd_params_pos, msg);
      break;
    // Change admin password
    //[ESP550]<password>pwd=<admin password>
    case 550:
      ESP550(cmd_params_pos, msg);
      break;
    // Change user password
    //[ESP555]<password>pwd=<admin/user password>
    case 555:
      ESP555(cmd_params_pos, msg);
      break;
    // Get fw version firmare target and fw version
    // eventually set time with pc time
    // output is JSON or plain text according parameter
    //[ESP800]<plain><time=YYYY-MM-DD-HH-MM-SS>
    case 800:
      ESP800(cmd_params_pos, msg);
      break;

    // Get state / Set Enable / Disable Serial Communication
    //[ESP900]<ENABLE/DISABLE>
    case 900:
      ESP900(cmd_params_pos, msg);
      break;
    // Get / Set Serial Baud Rate
    //[ESP901]<BAUD RATE> json=<no> pwd=<admin/user password>
    case 901:
      ESP901(cmd_params_pos, msg);
      break;


    default:
      msg->target = msg->origin;
      esp3d_log("Invalid Command: %d", cmd);
      if (hasTag(msg, cmd_params_pos, "json")) {
        String tmpstr = "{\"cmd\":\"[ESP";
        tmpstr += String(cmd);
        tmpstr += "]\",\"status\":\"error\",\"data\":\"Invalid Command\"}";
        if (!dispatch(msg, tmpstr.c_str())) {
          esp3d_log_e("Out of memory");
        }
      } else {
        String tmpstr = "Invalid Command: [ESP";
        tmpstr += String(cmd);
        tmpstr += "]\n";
        if (!dispatch(msg, tmpstr.c_str())) {
          esp3d_log_e("Out of memory");
        }
      }
  }
}

bool ESP3DCommands::dispatchSetting(bool json, const char *filter,
                                    ESP3DSettingIndex index, const char *help,
                                    const char **optionValues,
                                    const char **optionLabels, uint32_t maxsize,
                                    uint32_t minsize, uint32_t minsize2,
                                    uint8_t precision, const char *unit,
                                    bool needRestart, ESP3DClientType target,
                                    ESP3DRequest requestId, bool isFirst) {
  String tmpstr;
  String value;
  tmpstr.reserve(
      350);  // to save time and avoid several memories allocation delay
  const ESP3DSettingDescription *elementSetting =
      ESP3DSettings::getSettingPtr(index);
  if (!elementSetting) {
    return false;
  }
  switch (elementSetting->type) {
    case ESP3DSettingType::byte_t:
      value = String(ESP3DSettings::readByte(index));
      break;
    case ESP3DSettingType::integer_t:
      value = String(ESP3DSettings::readUint32(index));
      break;
    case ESP3DSettingType::ip_t:
      value = ESP3DSettings::readIPString(index);
      break;
    case ESP3DSettingType::float_t:
      // TODO Add float support ?
      value = "Not supported";
      break;
    case ESP3DSettingType::mask:
      // TODO Add Mask support ?
      value = "Not supported";
      break;
    case ESP3DSettingType::bitsfield:
      // TODO Add bitfield support ?
      value = "Not supported";
      break;
    default:  // String
      if (index == ESP_STA_PASSWORD || index == ESP_AP_PASSWORD ||

          index == ESP_ADMIN_PWD || index == ESP_USER_PWD) {  // hide passwords
                                                              // using  ********
        value = HIDDEN_PASSWORD;
      } else {
        value = ESP3DSettings::readString(index);
      }
  }
  if (json) {
    if (!isFirst) {
      tmpstr += ",";
    }
    tmpstr += "{\"F\":\"";
    tmpstr += filter;
    tmpstr += "\",\"P\":\"";
    tmpstr += String(static_cast<uint16_t>(index));
    tmpstr += "\",\"T\":\"";
    switch (elementSetting->type) {
      case ESP3DSettingType::byte_t:
        tmpstr += "B";
        break;
      case ESP3DSettingType::integer_t:
        tmpstr += "I";
        break;
      case ESP3DSettingType::ip_t:
        tmpstr += "A";
        break;
      case ESP3DSettingType::float_t:
        tmpstr += "F";
        break;
      case ESP3DSettingType::mask:
        tmpstr += "M";
        break;
      case ESP3DSettingType::bitsfield:
        tmpstr += "X";
        break;
      default:
        tmpstr += "S";
    }
    tmpstr += "\",\"V\":\"";
    tmpstr += value;  // TODO: need to encode string ?
    tmpstr += "\",\"H\":\"";
    tmpstr += help;
    tmpstr += "\"";
    if (needRestart) {
      tmpstr += ",\"R\":\"1\"";
    }
    if (optionValues && optionLabels) {
      tmpstr += ",\"O\":[";
      for (uint8_t i = 0; i < maxsize; i++) {
        if (i > 0) {
          tmpstr += ",";
        }
        tmpstr += "{\"";
        // be sure we have same size for both array to avoid overflow
        tmpstr += optionLabels[i];
        tmpstr += "\":\"";
        tmpstr += optionValues[i];
        tmpstr += "\"}";
      }
      tmpstr += "]";
    }
    if (unit) {
      tmpstr += ",\"R\":\"";
      tmpstr += unit;
      tmpstr += "\"";
    }
    if (precision != ((uint8_t)-1)) {
      tmpstr += ",\"E\":\"";
      tmpstr += String(precision);
      tmpstr += "\"";
    }
    if (maxsize != (uint32_t)-1 && !optionValues) {
      tmpstr += ",\"S\":\"";
      tmpstr += String(maxsize);
      tmpstr += "\"";
    }
    if (minsize != (uint32_t)-1) {
      tmpstr += ",\"M\":\"";
      tmpstr += String(minsize);
      tmpstr += "\"";
    }
    if (minsize2 != (uint32_t)-1) {
      tmpstr += ",\"MS\":\"";
      tmpstr += String(minsize2);
      tmpstr += "\"";
    }
    tmpstr += "}";
  } else {
    tmpstr = filter;
    tmpstr += "/";
    tmpstr += help;
    tmpstr += ": ";
    tmpstr += value;
    tmpstr += "\n";
  }
  return dispatch(tmpstr.c_str(), target, requestId, ESP3DMessageType::core);
}

bool ESP3DCommands::dispatchAuthenticationError(ESP3DMessage *msg, uint cmdid,
                                                bool json) {
  String tmpstr;
  if (!msg) {
    return false;
  }
  if (msg->target == ESP3DClientType::http) {
    msg->authentication_level = ESP3DAuthenticationLevel::not_authenticated;
  }
  // answer is one message, override for safety
  msg->type = ESP3DMessageType::unique;
  if (json) {
    tmpstr = "{\"cmd\":\"";
    tmpstr += String(cmdid);
    tmpstr +=
        "\",\"status\":\"error\",\"data\":\"Wrong authentication level\"}";
  } else {
    tmpstr = "Wrong authentication level\n";
  }
  return dispatch(msg, tmpstr.c_str());
}

bool ESP3DCommands::isStreamClient(ESP3DClientType client) {
  return client == ESP3DClientType::telnet ||
         client == ESP3DClientType::websocket ||
         client == ESP3DClientType::bluetooth ||
         client == ESP3DClientType::usb_cdc ||
         client == ESP3DClientType::serial_bridge;
}

// update authentication level of the client service
void ESP3DCommands::setClientAuthentication(ESP3DClientType client,
                                            ESP3DAuthenticationLevel level) {
  switch (client) {
    case ESP3DClientType::serial:
      esp3d_serial_service.setAuthentication(level);
      break;
    case ESP3DClientType::telnet:
      telnet_server.setAuthentication(level);
      break;
    case ESP3DClientType::websocket:
      websocket_data_server.setAuthentication(level);
      // a transfer belongs to the session: logout or expiry aborts it
      if (level == ESP3DAuthenticationLevel::guest) {
        websocket_data_server.closeTransfer();
      }
      break;
    default:
      break;
  }
  int8_t index = streamClientIndex(client);
  if (index >= 0) {
    _streamLoggedIn[index] = (level == ESP3DAuthenticationLevel::user ||
                              level == ESP3DAuthenticationLevel::admin);
    _streamLastActivity[index] = millis();
  }
}

int8_t ESP3DCommands::streamClientIndex(ESP3DClientType client) {
  switch (client) {
    case ESP3DClientType::telnet:
      return 0;
    case ESP3DClientType::websocket:
      return 1;
    case ESP3DClientType::bluetooth:
      return 2;
    case ESP3DClientType::usb_cdc:
      return 3;
    case ESP3DClientType::serial_bridge:
      return 4;
    default:
      return -1;
  }
}

uint32_t ESP3DCommands::getStreamSessionTimeout() {
  // read once, then updated by setStreamSessionTimeout()
  if (!_streamSessionTimeoutLoaded) {
    _streamSessionTimeout =
        1000 * 60 * ESP3DSettings::readByte(ESP_STREAM_SESSION_TIMEOUT);
    _streamSessionTimeoutLoaded = true;
  }
  return _streamSessionTimeout;
}

void ESP3DCommands::setStreamSessionTimeout(uint8_t minutes) {
  _streamSessionTimeout = 1000 * 60 * (uint32_t)minutes;
  _streamSessionTimeoutLoaded = true;
}

void ESP3DCommands::touchStreamClient(ESP3DClientType client) {
  int8_t index = streamClientIndex(client);
  if (index >= 0) {
    _streamLastActivity[index] = millis();
  }
}

// true if the session of the stream client just expired: it is back to guest
bool ESP3DCommands::checkStreamSessionExpiry(ESP3DClientType client) {
  int8_t index = streamClientIndex(client);
  if (index < 0 || !_streamLoggedIn[index]) {
    return false;
  }
  uint32_t timeout = getStreamSessionTimeout();
  if (timeout == 0 || (millis() - _streamLastActivity[index]) <= timeout) {
    return false;
  }
  // client disconnected meanwhile: service is already back to guest
  bool wasGuest =
      getClientAuthentication(client) == ESP3DAuthenticationLevel::guest;
  setClientAuthentication(client, ESP3DAuthenticationLevel::guest);
  // unsecured local link (serial security off) stays admin: nothing expired
  if (wasGuest ||
      getClientAuthentication(client) != ESP3DAuthenticationLevel::guest) {
    return false;
  }
  esp3d_log("Stream client %d: session expired", static_cast<uint8_t>(client));
  dispatch("session expired", client, no_id, ESP3DMessageType::unique,
           ESP3DClientType::command, ESP3DAuthenticationLevel::guest);
  return true;
}

// true if the stream client is connected but not authenticated
bool ESP3DCommands::isGuestClient(ESP3DClientType client) {
  checkStreamSessionExpiry(client);
  return getClientAuthentication(client) == ESP3DAuthenticationLevel::guest;
}

// effective authentication level of the stream client service
ESP3DAuthenticationLevel ESP3DCommands::getClientAuthentication(
    ESP3DClientType client) {
  ESP3DAuthenticationLevel level = ESP3DAuthenticationLevel::admin;
  switch (client) {
    case ESP3DClientType::serial:
      level = esp3d_serial_service.getAuthentication();
      break;
    case ESP3DClientType::telnet:
      level = telnet_server.getAuthentication();
      break;
    case ESP3DClientType::websocket:
      level = websocket_data_server.getAuthentication();
      break;
    default:
      break;
  }
  return level;
}

bool ESP3DCommands::dispatchAnswer(ESP3DMessage *msg, uint cmdid, bool json,
                                   bool hasError, const char *answerMsg) {
  String tmpstr;
  if (!msg || !answerMsg) {
    esp3d_log_e("no msg");
    return false;
  }
  // answer is one message, override for safety
  msg->type = ESP3DMessageType::unique;
  if (json) {
    tmpstr = "{\"cmd\":\"" + String(cmdid) + "\",\"status\":\"";

    if (hasError) {
      tmpstr += "error";
    } else {
      tmpstr += "ok";
    }
    tmpstr += "\",\"data\":";
    if (answerMsg[0] != '{') {
      tmpstr += "\"";
    }
    tmpstr += answerMsg;
    if (answerMsg[0] != '{') {
      tmpstr += "\"";
    }
    tmpstr += "}\n";
  } else {
    tmpstr = answerMsg;
    tmpstr += "\n";
  }
  return dispatch(msg, tmpstr.c_str());
}

bool ESP3DCommands::dispatchKeyValue(bool json, const char *key,
                                     const char *value, ESP3DClientType target,
                                     ESP3DRequest requestId, bool nested,
                                     bool isFirst) {
  String tmpstr = "";
  if (json) {
    if (!isFirst) {
      tmpstr += ",";
    }
    if (nested) {
      tmpstr += "{";
    }
    tmpstr += "\"";
  }
  tmpstr += key;
  if (json) {
    tmpstr += "\":\"";
  } else {
    tmpstr += ": ";
  }
  tmpstr += value;
  if (json) {
    tmpstr += "\"";
    if (nested) {
      tmpstr += "}";
    }
  } else {
    tmpstr += "\n";
  }
  return dispatch(tmpstr.c_str(), target, requestId, ESP3DMessageType::core);
}

bool ESP3DCommands::dispatchIdValue(bool json, const char *Id,
                                    const char *value, ESP3DClientType target,
                                    ESP3DRequest requestId, bool isFirst) {
  String tmpstr = "";
  if (json) {
    if (!isFirst) {
      tmpstr += ",";
    }
    tmpstr += "{\"id\":\"";
  }
  tmpstr += Id;
  if (json) {
    tmpstr += "\",\"value\":\"";
  } else {
    tmpstr += ": ";
  }
  tmpstr += value;
  if (json) {
    tmpstr += "\"}";
  } else {
    tmpstr += "\n";
  }
  return dispatch(tmpstr.c_str(), target, requestId, ESP3DMessageType::core);
}

bool ESP3DCommands::formatCommand(char *cmd, size_t len) {
  uint sizestr = strlen(cmd);
  if (len > sizestr + 2) {
    cmd[sizestr] = '\n';
    cmd[sizestr + 1] = 0x0;
    return true;
  }
  if (sizestr == len && cmd[sizestr - 1] == '\n') {
    return true;
  }
  return false;
}

void ESP3DCommands::process(ESP3DMessage *msg) {
  static bool lastIsESP3D = false;
  if (!msg) {
    esp3d_log_e("no msg");
    return;
  }
  // anything received from a stream client is activity
  if (isStreamClient(msg->origin)) {
    if (checkStreamSessionExpiry(msg->origin)) {
      // effective level: unsecured serial links stay admin
      msg->authentication_level = getClientAuthentication(msg->origin);
    }
    touchStreamClient(msg->origin);
  }
  esp3d_log("Processing message %d", msg->size);
  if (is_esp_command(msg->data, msg->size)) {
    esp3d_log("Detected ESP command");
    lastIsESP3D = true;
    uint cmdId = 0;
    uint espcmdpos = 0;
    bool startcmd = false;
    bool endcmd = false;
    for (uint i = 0; i < msg->size && espcmdpos == 0; i++) {
      if (char(msg->data[i]) == ']') {  // start command flag
        endcmd = true;
        espcmdpos = i + 1;
      } else if (char(msg->data[i]) == '[') {  // end command flag
        startcmd = true;
      } else if (startcmd && !endcmd &&
                 std::isdigit(static_cast<unsigned char>(
                     char(msg->data[i])))) {  // command id
        if (cmdId != 0) {
          cmdId = (cmdId * 10);
        }
        cmdId += (msg->data[i] - 48);
      }
    }
    // execute esp command
    esp3d_log("Execute internal command %d", cmdId);
    execute_internal_command(cmdId, espcmdpos, msg);
  } else {
    // Work around to avoid to dispatch single \n or \r to everyone as it is
    // part of previous ESP3D command
    if (msg->size == 1 &&
        ((char(msg->data[0]) == '\n') || (char(msg->data[0]) == '\r')) &&
        lastIsESP3D) {
      lastIsESP3D = false;
      // delete message
      esp3d_log("Delete message");
      esp3d_message_manager.deleteMsg(msg);
      return;
    }
    lastIsESP3D = false;
    // a guest stream client can only send ESP commands to authenticate
    if (isStreamClient(msg->origin) &&
        msg->authentication_level == ESP3DAuthenticationLevel::guest) {
      bool isEmpty = true;
      for (size_t i = 0; i < msg->size && isEmpty; i++) {
        if (!std::isspace(static_cast<unsigned char>(msg->data[i]))) {
          isEmpty = false;
        }
      }
      if (isEmpty) {
        esp3d_message_manager.deleteMsg(msg);
        return;
      }
      esp3d_log_e("Guest client %d: message refused",
                  static_cast<uint8_t>(msg->origin));
      msg->target = msg->origin;
      msg->origin = ESP3DClientType::command;
      msg->type = ESP3DMessageType::unique;
      dispatch(msg, "error: authentication required, use [ESP500] "
                    "pwd=<password>");
      return;
    }
    esp3d_log("Dispatch message: %s", msg->data);
    dispatch(msg);
  }
}
bool ESP3DCommands::dispatch(ESP3DMessage *msg, const char *sbuf) {
  return dispatch(msg, (uint8_t *)sbuf, strlen(sbuf));
}

bool ESP3DCommands::dispatch(ESP3DMessage *msg, uint8_t *sbuf, size_t len) {
  if (!msg) {
    esp3d_log_e("no msg");
    return false;
  }
  // check is need \n at the end of the command
  if (msg->type == ESP3DMessageType::unique ||
      msg->type == ESP3DMessageType::tail) {
    esp3d_log("unique or tail message :*%s*", (char *)sbuf);
    if (!formatCommand((char *)sbuf, len)) {
      esp3d_log("format command failed");
      String tmpstr = "";
      tmpstr.reserve(len + 2);
      for (uint i = 0; i < len; i++) {
        tmpstr += char(sbuf[i]);
      }
      tmpstr += '\n';
      esp3d_log("update command success: *%s*", tmpstr.c_str());
      if (!esp3d_message_manager.setDataContent(msg, (uint8_t *)tmpstr.c_str(),
                                               tmpstr.length())) {
        esp3d_log_e("set data content failed");
        esp3d_message_manager.deleteMsg(msg);
        return false;
      }
    } else {
      esp3d_log("format command success, no need to update");
      if (!esp3d_message_manager.setDataContent(msg, sbuf, len)) {
        esp3d_log_e("set data content failed");
        esp3d_message_manager.deleteMsg(msg);
        return false;
      }
    }
  } else {
    esp3d_log("not unique or tail message");
    if (msg->type == ESP3DMessageType::realtimecmd){
      esp3d_log("realtime command");
    }
    if (!esp3d_message_manager.setDataContent(msg, sbuf, len)) {
      esp3d_log_e("set data content failed");
      esp3d_message_manager.deleteMsg(msg);
      return false;
    }
  }
  return dispatch(msg);
}

bool ESP3DCommands::dispatch(uint8_t *sbuf, size_t size, ESP3DClientType target,
                             ESP3DRequest requestId, ESP3DMessageType type,
                             ESP3DClientType origin,
                             ESP3DAuthenticationLevel authentication_level) {
  ESP3DMessage *newMsgPtr = esp3d_message_manager.newMsg(origin, target);
  if (newMsgPtr) {
    newMsgPtr->request_id = requestId;
    newMsgPtr->type = type;
    newMsgPtr->authentication_level = authentication_level;
    return dispatch(newMsgPtr, sbuf, size);
  }
  esp3d_log_e("no newMsgPtr");
  return false;
}
bool ESP3DCommands::dispatch(const char *sbuf, ESP3DClientType target,
                             ESP3DRequest requestId, ESP3DMessageType type,
                             ESP3DClientType origin,
                             ESP3DAuthenticationLevel authentication_level) {
  ESP3DMessage *newMsgPtr = esp3d_message_manager.newMsg(origin, target);
  if (newMsgPtr) {
    newMsgPtr->request_id = requestId;
    newMsgPtr->type = type;
    newMsgPtr->authentication_level = authentication_level;
    return dispatch(newMsgPtr, sbuf);
  }
  esp3d_log_e("no newMsgPtr");
  return false;
}

ESP3DClientType ESP3DCommands::getOutputClient(bool fromSettings) {
//It is a setting only if there is a choice between USB/Serial 
  (void)fromSettings;
  //if not setting, then it is the default one, which is hardcoded
  esp3d_log("OutputClient: %d %s", static_cast<uint8_t>(_output_client),
            GETCLIENTSTR(_output_client));
  return _output_client;

}

bool ESP3DCommands::dispatch(ESP3DMessage *msg) {
  bool sendOk = true;
  String tmp;
  esp3d_log("Dispatch message data: %s", (const char *)msg->data);
  if (!msg) {
    esp3d_log_e("no msg");
    return false;
  }
  // currently only echo back no test done on success
  // TODO check add is successful
  switch (msg->target) {
    case ESP3DClientType::no_client:
      esp3d_log("No client message");
      esp3d_message_manager.deleteMsg(msg);
      break;
    case ESP3DClientType::serial:
      esp3d_log("Serial message");
      if (!esp3d_serial_service.dispatch(msg)) {
        sendOk = false;
        esp3d_log_e("Serial dispatch failed");
      }
      break;





    case ESP3DClientType::websocket:
      esp3d_log("Websocket message");
      if (!websocket_data_server.dispatch(msg)) {
        sendOk = false;
        esp3d_log_e("Telnet dispatch failed");
      }
      break;

    case ESP3DClientType::telnet:
      esp3d_log("Telnet message");
      if (!telnet_server.dispatch(msg)) {
        sendOk = false;
        esp3d_log_e("Telnet dispatch failed");
      }
      break;

    case ESP3DClientType::raw_telnet:
      esp3d_log("Raw telnet message");
      if (!raw_telnet_server.dispatch(msg)) {
        sendOk = false;
        esp3d_log_e("Raw telnet dispatch failed");
      }
      break;


    case ESP3DClientType::webui_websocket:
      esp3d_log("Webui websocket message");
      if (!websocket_terminal_server.dispatch(msg)) {
        sendOk = false;
        esp3d_log_e("Webui websocket dispatch failed");
      }
      break;
    case ESP3DClientType::http:
      esp3d_log("Http message");
      if (!HTTP_Server::dispatch(msg)) {
        sendOk = false;
        esp3d_log_e("Webui websocket dispatch failed");
      }
      break;



    case ESP3DClientType::all_clients:
      esp3d_log("All clients message");
      // Add each client one by one








      if (msg->origin != ESP3DClientType::telnet &&
          telnet_server.isConnected() &&
          !isGuestClient(ESP3DClientType::telnet)) {
        if (msg->target == ESP3DClientType::all_clients) {
          // become the reference message
          msg->target = ESP3DClientType::telnet;
        } else {
          // duplicate message because current is  already pending
          ESP3DMessage *copy_msg = esp3d_message_manager.copyMsg(*msg);
          if (copy_msg) {
            copy_msg->target = ESP3DClientType::telnet;
            dispatch(copy_msg);
          } else {
            esp3d_log_e("Cannot duplicate message for telnet");
          }
        }
      } else {
        if (msg->origin != ESP3DClientType::telnet)
          esp3d_log("Telnet not connected");
      }

      if (msg->origin != ESP3DClientType::raw_telnet &&
          raw_telnet_server.isConnected()) {
        if (msg->target == ESP3DClientType::all_clients) {
          // become the reference message
          msg->target = ESP3DClientType::raw_telnet;
        } else {
          // duplicate message because current is  already pending
          ESP3DMessage *copy_msg = esp3d_message_manager.copyMsg(*msg);
          if (copy_msg) {
            copy_msg->target = ESP3DClientType::raw_telnet;
            dispatch(copy_msg);
          } else {
            esp3d_log_e("Cannot duplicate message for raw telnet");
          }
        }
      }

                     // connection of the server
      if (msg->origin != ESP3DClientType::webui_websocket &&
          websocket_terminal_server.isConnected()) {
        if (msg->target == ESP3DClientType::all_clients) {
          // become the reference message
          msg->target = ESP3DClientType::webui_websocket;
        } else {
          // duplicate message because current is  already pending
          ESP3DMessage *copy_msg = esp3d_message_manager.copyMsg(*msg);
          if (copy_msg) {
            copy_msg->target = ESP3DClientType::webui_websocket;
            dispatch(copy_msg);
          } else {
            esp3d_log_e("Cannot duplicate message for webui_websocket");
          }
        }
      } else {
        if (msg->origin != ESP3DClientType::webui_websocket)
          esp3d_log("Webui websocket not connected");
      }

      if (msg->origin != ESP3DClientType::websocket &&
          websocket_data_server.isConnected() &&
          !isGuestClient(ESP3DClientType::websocket)) {
        if (msg->target == ESP3DClientType::all_clients) {
          // become the reference message
          msg->target = ESP3DClientType::websocket;
        } else {
          // duplicate message because current is  already pending
          ESP3DMessage *copy_msg = esp3d_message_manager.copyMsg(*msg);
          if (copy_msg) {
            copy_msg->target = ESP3DClientType::websocket;
            dispatch(copy_msg);
          } else {
            esp3d_log_e("Cannot duplicate message for websocket");
          }
        }
      } else {
        if (msg->origin != ESP3DClientType::websocket)
          esp3d_log("Websocket not connected");
      }

      //...

      // Send pending if any or cancel message is no client did handle it
      if (msg->target == ESP3DClientType::all_clients) {
        esp3d_log("No client handled message, send pending");
        sendOk = false;
      } else {
        return dispatch(msg);
      }
      break;
    default:
      esp3d_log_e("No valid target specified %d for %s",
                  static_cast<uint8_t>(msg->target), (char *)msg->data);
      sendOk = false;
  }
  // clear message
  if (!sendOk) {
    esp3d_log_e("Send msg failed");
    esp3d_message_manager.deleteMsg(msg);
  }
  return sendOk;
}
