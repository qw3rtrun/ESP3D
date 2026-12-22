/*
 ESP100.cpp - ESP3D command class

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
#include "../esp3d_commands.h"
#include "../esp3d_settings.h"

#define COMMAND_ID 0
const char* help[] = {
    "[ESP] (id) - display this help",
    "[ESP100](SSID) - display/set STA SSID",
    "[ESP101](Password) - set STA password",
    "[ESP102](Mode) - display/set STA IP mode (DHCP/STATIC)",
    "[ESP103](IP=xxxx MSK=xxxx GW=xxxx) - display/set STA IP/Mask/GW",
    "[ESP104](State) - display/set sta fallback mode which can be WIFI-SETUP, "
    "OFF",
    "[ESP105](SSID) - display/set AP SSID",
    "[ESP106](Password) - set AP password",
    "[ESP107](IP) - display/set AP IP",
    "[ESP108](Chanel) - display/set AP chanel",
    "[ESP109](State) - display/set sta rejoin from setup fallback which can "
    "be ON, OFF",
    "[ESP110](State) - display/set radio state which can be WIFI-STA, "
    "WIFI-AP, WIFI-SETUP, OFF",
    "[ESP111](ALL) - display current IP and network informations",
    "[ESP112](Hostname) - display/set Hostname",
    "[ESP114](State) - display/set boot Network state which can be ON, OFF",
    "[ESP115](State) - display/set immediate Network state which can be ON, "
    "OFF",
    "[ESP120](State) - display/set HTTP state which can be ON, OFF",
    "[ESP121](Port) - display/set HTTP port ",
    "[ESP130](State) - display/set Telnet state which can be ON, OFF, CLOSE",
    "[ESP131](Port) - display/set Telnet port",
    "[ESP160](State) - display/set WebSocket state which can be ON, OFF, CLOSE",
    "[ESP161](Port) - display/set WebSocket port",
    "[ESP400] - display ESP3D settings",
    "[ESP401]P=(position) T=(type) V=(value) - Set specific setting",
    "[ESP410] - display available AP list (limited to 30)",
    "[ESP420] - display ESP3D current status",
    "[ESP444](Cmd) - set ESP3D state (RESET/RESTART)",
    "[ESP450] - display ESP3D list on network",
    "[ESP500](LOGOUT) - display authentication level / log out",
    "[ESP510](timeout) - set/display session time out in minutes",
    "[ESP550](password) - change admin password",
    "[ESP555](password) - change user password",
    "[ESP800](setup=0/1) - display FW informations / set setup state",
    "[ESP900](ENABLE/DISABLE) - display/set serial state",
    "[ESP901]<BAUD RATE> - display/set UART baud rate",
    "[ESP902](Framing) - display/set UART framing like 8N1, 7E1",
    "[ESP903](Pins) - display/set UART pins which can be DEFAULT, SWAPPED, "
    "TX2",
};
const uint cmdlist[] = {
    0,   100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111,
    112, 114, 115, 120, 121, 130, 131, 160, 161, 400, 401, 410, 420,
    444, 450, 500, 510, 550, 555, 800, 900, 901, 902, 903,
};

// ESP3D Help
//[ESP0] or [ESP]<command>
void ESP3DCommands::ESP0(int cmd_params_pos, ESP3DMessage* msg) {
  ESP3DClientType target = msg->origin;
  ESP3DRequest requestId = msg->request_id;
  msg->target = target;
  msg->origin = ESP3DClientType::command;
  String tmpstr;
  const uint cmdNb = sizeof(help) / sizeof(char*);
  static_assert(sizeof(help) / sizeof(char*) == sizeof(cmdlist) / sizeof(uint),
                "help and cmdlist out of sync");
  tmpstr = get_clean_param(msg, cmd_params_pos);
  if (tmpstr.length() == 0) {
    // use msg for first answer
    msg->type = ESP3DMessageType::head;
    if (!dispatch(msg, "{\"cmd\":\"0\",\"status\":\"ok\",\"data\":[")) {
      esp3d_log_e("Error sending command to clients");
      return;
    }
    yield();
    for (uint i = 0; i < cmdNb; i++) {
      tmpstr = i > 0 ? ",{\"id\":\"" : "{\"id\":\"";
      tmpstr += String(cmdlist[i]);
      tmpstr += "\",\"help\":\"";
      tmpstr += help[i];
      tmpstr += "\"}";
      if (!dispatch(tmpstr.c_str(), target, requestId,
                    ESP3DMessageType::core)) {
        esp3d_log_e("Error sending answer to clients");
        return;
      }
      yield();
    }
    if (!dispatch("]}", target, requestId, ESP3DMessageType::tail)) {
      esp3d_log_e("Error sending answer to clients");
    }
    return;
  }
  uint cmdval = atoi(tmpstr.c_str());
  for (uint i = 0; i < cmdNb; i++) {
    if (cmdlist[i] == cmdval) {
      tmpstr = "{\"id\":\"";
      tmpstr += String(cmdval);
      tmpstr += "\",\"help\":\"";
      tmpstr += help[i];
      tmpstr += "\"}";
      dispatchAnswer(msg, COMMAND_ID, false, tmpstr.c_str(), true);
      return;
    }
  }
  tmpstr = "This command is not supported: ";
  tmpstr += String(cmdval);
  dispatchAnswer(msg, COMMAND_ID, true, tmpstr.c_str());
}
