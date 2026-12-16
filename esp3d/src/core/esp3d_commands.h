/*
  esp3d_commands.h - ESP3D commands class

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

#ifndef COMMANDS_H
#define COMMANDS_H
#include <Arduino.h>

#include "../modules/authentication/authentication_service.h"
#include "esp3d_message.h"

class ESP3DCommands {
 public:
  ESP3DCommands();
  ~ESP3DCommands();
  void process(ESP3DMessage* msg);

  bool is_esp_command(uint8_t* sbuf, size_t len);

  void execute_internal_command(int cmd, int cmd_params_pos, ESP3DMessage* msg);

  const char* get_param(ESP3DMessage* msg, uint start, const char* label,
                        bool* found = nullptr);

  const char* get_param(const char* data, uint size, uint start,
                        const char* label, bool* found = nullptr);

  const char* format_response(uint cmdID, bool isjson = false, bool isok = true,
                              const char* message = "");

  bool hasTag(ESP3DMessage* msg, uint start, const char* label);
  const char* get_clean_param(ESP3DMessage* msg, uint start);
  bool has_param(ESP3DMessage* msg, uint start);

  void ESP0(int cmd_params_pos, ESP3DMessage* msg);
  void ESP100(int cmd_params_pos, ESP3DMessage* msg);
  void ESP101(int cmd_params_pos, ESP3DMessage* msg);
  void ESP102(int cmd_params_pos, ESP3DMessage* msg);
  void ESP103(int cmd_params_pos, ESP3DMessage* msg);
  void ESP104(int cmd_params_pos, ESP3DMessage* msg);
  void ESP105(int cmd_params_pos, ESP3DMessage* msg);
  void ESP106(int cmd_params_pos, ESP3DMessage* msg);
  void ESP107(int cmd_params_pos, ESP3DMessage* msg);
  void ESP108(int cmd_params_pos, ESP3DMessage* msg);
  void ESP109(int cmd_params_pos, ESP3DMessage* msg);
  void ESP110(int cmd_params_pos, ESP3DMessage* msg);
  void ESP111(int cmd_params_pos, ESP3DMessage* msg);
  void ESP112(int cmd_params_pos, ESP3DMessage* msg);
  void ESP114(int cmd_params_pos, ESP3DMessage* msg);
  void ESP115(int cmd_params_pos, ESP3DMessage* msg);
  void ESP120(int cmd_params_pos, ESP3DMessage* msg);
  void ESP121(int cmd_params_pos, ESP3DMessage* msg);
  void ESP130(int cmd_params_pos, ESP3DMessage* msg);
  void ESP131(int cmd_params_pos, ESP3DMessage* msg);
  void ESP132(int cmd_params_pos, ESP3DMessage* msg);
  void ESP133(int cmd_params_pos, ESP3DMessage* msg);
  void ESP150(int cmd_params_pos, ESP3DMessage* msg);
  void ESP160(int cmd_params_pos, ESP3DMessage* msg);
  void ESP161(int cmd_params_pos, ESP3DMessage* msg);
  void ESP220(int cmd_params_pos, ESP3DMessage* msg);
  void ESP290(int cmd_params_pos, ESP3DMessage* msg);
  void ESP400(int cmd_params_pos, ESP3DMessage* msg);
  void ESP401(int cmd_params_pos, ESP3DMessage* msg);
  void ESP410(int cmd_params_pos, ESP3DMessage* msg);
  void ESP420(int cmd_params_pos, ESP3DMessage* msg);
  void ESP444(int cmd_params_pos, ESP3DMessage* msg);
  void ESP450(int cmd_params_pos, ESP3DMessage* msg);
  void ESP500(int cmd_params_pos, ESP3DMessage* msg);
  void ESP510(int cmd_params_pos, ESP3DMessage* msg);
  void ESP550(int cmd_params_pos, ESP3DMessage* msg);
  void ESP555(int cmd_params_pos, ESP3DMessage* msg);
  void ESP800(int cmd_params_pos, ESP3DMessage* msg);
  void ESP900(int cmd_params_pos, ESP3DMessage* msg);
  void ESP901(int cmd_params_pos, ESP3DMessage* msg);
  bool dispatch(const char* sbuf, ESP3DClientType target,
                ESP3DRequest requestId,
                ESP3DMessageType type = ESP3DMessageType::head,
                ESP3DClientType origin = ESP3DClientType::command,
                ESP3DAuthenticationLevel authentication_level =
                    ESP3DAuthenticationLevel::guest);
  bool dispatch(ESP3DMessage* msg, const char* sbuf);
  bool dispatch(ESP3DMessage* msg, uint8_t* sbuf, size_t len);
  bool dispatch(ESP3DMessage* msg);
  bool dispatchAnswer(ESP3DMessage* msg, uint cmdid, bool json, bool hasError,
                      const char* answerMsg);
  bool dispatchIdValue(bool json, const char* Id, const char* value,
                       ESP3DClientType target, ESP3DRequest requestId,
                       bool isFirst = false);
  bool dispatchKeyValue(bool json, const char* key, const char* value,
                        ESP3DClientType target, ESP3DRequest requestId,
                        bool nested = false, bool isFirst = false);
  bool dispatch(uint8_t* sbuf, size_t size, ESP3DClientType target,
                ESP3DRequest requestId, ESP3DMessageType type,
                ESP3DClientType origin,
                ESP3DAuthenticationLevel authentication_level);
  bool dispatchSetting(bool json, const char* filter, ESP3DSettingIndex index,
                       const char* help, const char** optionValues,
                       const char** optionLabels, uint32_t maxsize,
                       uint32_t minsize, uint32_t minsize2, uint8_t precision,
                       const char* unit, bool needRestart,
                       ESP3DClientType target, ESP3DRequest requestId,
                       bool isFirst = false);
  bool dispatchAuthenticationError(ESP3DMessage* msg, uint cmdid, bool json);
  // user stream clients (telnet, websocket data, bluetooth, usb cdc, serial
  // bridge) that must authenticate with pwd= before using the machine
  bool isStreamClient(ESP3DClientType client);
  bool isGuestClient(ESP3DClientType client);
  void setClientAuthentication(ESP3DClientType client,
                               ESP3DAuthenticationLevel level);
  // stream session: activity is anything received from the remote client,
  // the session expires after the stream session timeout (0 = never)
  void touchStreamClient(ESP3DClientType client);
  bool checkStreamSessionExpiry(ESP3DClientType client);
  void setStreamSessionTimeout(uint8_t minutes);
  bool formatCommand(char* cmd, size_t len);
  ESP3DClientType getOutputClient(bool fromSettings = false);
  void setOutputClient(ESP3DClientType output_client) {
    _output_client = output_client;
  }

 private:
  ESP3DClientType _output_client;
  static const uint8_t STREAM_CLIENTS_COUNT = 5;
  int8_t streamClientIndex(ESP3DClientType client);
  ESP3DAuthenticationLevel getClientAuthentication(ESP3DClientType client);
  uint32_t getStreamSessionTimeout();
  uint32_t _streamSessionTimeout;  // ms
  bool _streamSessionTimeoutLoaded;
  uint32_t _streamLastActivity[STREAM_CLIENTS_COUNT];
  bool _streamLoggedIn[STREAM_CLIENTS_COUNT];
};

extern ESP3DCommands esp3d_commands;

#endif  // COMMANDS_H
