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
#include "esp3d_commands.h"

#include "../include/esp3d_config.h"
#include "esp3d.h"
#include "esp3d_settings.h"
#include "esp3d_string.h"

#if defined(ESP_LOG_FEATURE)
const char* const esp3dclientstr[] = {"no_client", "http", "command", "system"};
#define GETCLIENTSTR(id)                                            \
  static_cast<uint8_t>(id) < sizeof(esp3dclientstr) / sizeof(char*) \
      ? esp3dclientstr[static_cast<uint8_t>(id)]                    \
      : "Out of index"

const char* const esp3dmsgstr[] = {"head", "core", "tail", "unique"};
static_assert(sizeof(esp3dmsgstr) / sizeof(esp3dmsgstr[0]) ==
                  static_cast<uint8_t>(ESP3DMessageType::unique) + 1,
              "esp3dmsgstr out of sync with ESP3DMessageType");
#define GETMSGTYPESTR(id)                                                    \
  static_cast<uint8_t>(id) <= static_cast<uint8_t>(ESP3DMessageType::unique) \
      ? esp3dmsgstr[static_cast<uint8_t>(id)]                                \
      : "Out of index"

#endif  // defined(ESP_LOG_FEATURE)

#include "../modules/http/http_server.h"

ESP3DCommands esp3d_commands;

ESP3DCommands::ESP3DCommands() {}

ESP3DCommands::~ESP3DCommands() {}

// check if current line is an [ESPXXX] command
bool ESP3DCommands::is_esp_command(uint8_t* sbuf, size_t len) {
  if (len < 5) {
    return false;
  }
  if ((char(sbuf[0]) == '[') && (char(sbuf[1]) == 'E') &&
      (char(sbuf[2]) == 'S') && (char(sbuf[3]) == 'P') &&
      ((char(sbuf[4]) == ']') || (char(sbuf[5]) == ']') ||
       (char(sbuf[6]) == ']') || (char(sbuf[7]) == ']'))) {
    return true;
  }
  return false;
}

const char* ESP3DCommands::format_response(uint cmdID, bool isjson, bool isok,
                                           const char* message) {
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

bool ESP3DCommands::hasTag(ESP3DMessage* msg, uint start, const char* label) {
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

const char* ESP3DCommands::get_param(ESP3DMessage* msg, uint start,
                                     const char* label, bool* found) {
  if (!msg) {
    esp3d_log_e("no message");
    return "";
  }
  return get_param((const char*)msg->data, msg->size, start, label, found);
}

const char* ESP3DCommands::get_param(const char* data, uint size, uint start,
                                     const char* label, bool* found) {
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

const char* ESP3DCommands::get_clean_param(ESP3DMessage* msg, uint start) {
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

bool ESP3DCommands::has_param(ESP3DMessage* msg, uint start) {
  return strlen(get_clean_param(msg, start)) != 0;
}

void ESP3DCommands::execute_internal_command(int cmd, int cmd_params_pos,
                                             ESP3DMessage* msg) {
  if (!msg) {
    esp3d_log_e("no msg for cmd %d", cmd);
    return;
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
    // Set fallback mode which can be WIFI-SETUP, OFF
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

      // Set radio state at boot which can be WIFI-STA, WIFI-AP, WIFI-SETUP,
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
    // Get/Set boot Network (WiFi) state which can be ON, OFF
    //[ESP114]<state>pwd=<admin password>
    case 114:
      ESP114(cmd_params_pos, msg);
      break;
      // Get/Set immediate Network (WiFi) state which can be ON, OFF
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
    // Get / Set UART framing
    //[ESP902]<8N1/7E1/...> json=<no>
    case 902:
      ESP902(cmd_params_pos, msg);
      break;
    // Get / Set UART pins
    //[ESP903]<DEFAULT/SWAPPED/TX2> json=<no>
    case 903:
      ESP903(cmd_params_pos, msg);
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

bool ESP3DCommands::dispatchSetting(bool json, const char* filter,
                                    ESP3DSettingIndex index, const char* help,
                                    const char** optionValues,
                                    const char** optionLabels, uint32_t maxsize,
                                    uint32_t minsize, uint32_t minsize2,
                                    uint8_t precision, const char* unit,
                                    bool needRestart, ESP3DClientType target,
                                    ESP3DRequest requestId, bool isFirst) {
  String tmpstr;
  String value;
  tmpstr.reserve(
      350);  // to save time and avoid several memories allocation delay
  const ESP3DSettingDescription* elementSetting =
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
      default:
        tmpstr += "S";
    }
    tmpstr += "\",\"V\":\"";
    tmpstr += esp3d_string::jsonEscape(value.c_str());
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

bool ESP3DCommands::dispatchAuthenticationError(ESP3DMessage* msg, uint cmdid,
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

bool ESP3DCommands::dispatchAnswer(ESP3DMessage* msg, uint cmdid, bool json,
                                   bool hasError, const char* answerMsg) {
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

bool ESP3DCommands::dispatchKeyValue(bool json, const char* key,
                                     const char* value, ESP3DClientType target,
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
  tmpstr += json ? esp3d_string::jsonEscape(value) : value;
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

bool ESP3DCommands::dispatchIdValue(bool json, const char* Id,
                                    const char* value, ESP3DClientType target,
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
  tmpstr += json ? esp3d_string::jsonEscape(value) : value;
  if (json) {
    tmpstr += "\"}";
  } else {
    tmpstr += "\n";
  }
  return dispatch(tmpstr.c_str(), target, requestId, ESP3DMessageType::core);
}

bool ESP3DCommands::formatCommand(char* cmd, size_t len) {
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

// Only HTTP /command comes here: [ESPxxx] commands run, anything else is
// refused (the UART belongs to the bridge client)
void ESP3DCommands::process(ESP3DMessage* msg) {
  if (!msg) {
    esp3d_log_e("no msg");
    return;
  }
  if (!is_esp_command(msg->data, msg->size)) {
    msg->target = msg->origin;
    msg->origin = ESP3DClientType::command;
    msg->type = ESP3DMessageType::unique;
    dispatch(msg, "error: only [ESPxxx] commands are accepted");
    return;
  }
  uint cmdId = 0;
  uint espcmdpos = 0;
  bool startcmd = false;
  for (uint i = 0; i < msg->size && espcmdpos == 0; i++) {
    char c = char(msg->data[i]);
    if (c == ']') {
      espcmdpos = i + 1;
    } else if (c == '[') {
      startcmd = true;
    } else if (startcmd && std::isdigit(static_cast<unsigned char>(c))) {
      cmdId = cmdId * 10 + (c - '0');
    }
  }
  esp3d_log("Execute internal command %d", cmdId);
  execute_internal_command(cmdId, espcmdpos, msg);
}

bool ESP3DCommands::dispatch(ESP3DMessage* msg, const char* sbuf) {
  return dispatch(msg, (uint8_t*)sbuf, strlen(sbuf));
}

bool ESP3DCommands::dispatch(ESP3DMessage* msg, uint8_t* sbuf, size_t len) {
  if (!msg) {
    esp3d_log_e("no msg");
    return false;
  }
  // check is need \n at the end of the command
  if (msg->type == ESP3DMessageType::unique ||
      msg->type == ESP3DMessageType::tail) {
    esp3d_log("unique or tail message :*%s*", (char*)sbuf);
    if (!formatCommand((char*)sbuf, len)) {
      esp3d_log("format command failed");
      String tmpstr = "";
      tmpstr.reserve(len + 2);
      for (uint i = 0; i < len; i++) {
        tmpstr += char(sbuf[i]);
      }
      tmpstr += '\n';
      esp3d_log("update command success: *%s*", tmpstr.c_str());
      if (!esp3d_message_manager.setDataContent(msg, (uint8_t*)tmpstr.c_str(),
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
    if (!esp3d_message_manager.setDataContent(msg, sbuf, len)) {
      esp3d_log_e("set data content failed");
      esp3d_message_manager.deleteMsg(msg);
      return false;
    }
  }
  return dispatch(msg);
}

bool ESP3DCommands::dispatch(uint8_t* sbuf, size_t size, ESP3DClientType target,
                             ESP3DRequest requestId, ESP3DMessageType type,
                             ESP3DClientType origin,
                             ESP3DAuthenticationLevel authentication_level) {
  ESP3DMessage* newMsgPtr = esp3d_message_manager.newMsg(origin, target);
  if (newMsgPtr) {
    newMsgPtr->request_id = requestId;
    newMsgPtr->type = type;
    newMsgPtr->authentication_level = authentication_level;
    return dispatch(newMsgPtr, sbuf, size);
  }
  esp3d_log_e("no newMsgPtr");
  return false;
}
bool ESP3DCommands::dispatch(const char* sbuf, ESP3DClientType target,
                             ESP3DRequest requestId, ESP3DMessageType type,
                             ESP3DClientType origin,
                             ESP3DAuthenticationLevel authentication_level) {
  ESP3DMessage* newMsgPtr = esp3d_message_manager.newMsg(origin, target);
  if (newMsgPtr) {
    newMsgPtr->request_id = requestId;
    newMsgPtr->type = type;
    newMsgPtr->authentication_level = authentication_level;
    return dispatch(newMsgPtr, sbuf);
  }
  esp3d_log_e("no newMsgPtr");
  return false;
}

// Answers go to the HTTP request that asked; anything else has no reader
bool ESP3DCommands::dispatch(ESP3DMessage* msg) {
  if (!msg) {
    esp3d_log_e("no msg");
    return false;
  }
  bool toHttp = msg->target == ESP3DClientType::http;
  if (toHttp && HTTP_Server::dispatch(msg)) {
    return true;
  }
  esp3d_log("No reader for target %d", static_cast<uint8_t>(msg->target));
  esp3d_message_manager.deleteMsg(msg);
  return !toHttp;
}
