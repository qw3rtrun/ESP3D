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
const char* help[] = {
    "[ESP] (id) - display this help",
    "[ESP100](SSID) - display/set STA SSID",
    "[ESP101](Password) - set STA password",
    "[ESP102](Mode) - display/set STA IP mode (DHCP/STATIC)",
    "[ESP103](IP=xxxx MSK=xxxx GW=xxxx) - display/set STA IP/Mask/GW",
    "[ESP104](State) - display/set sta fallback mode which can be BT, WIFI-SETUP, "
    "OFF",
    "[ESP105](SSID) - display/set AP SSID",
    "[ESP106](Password) - set AP password",
    "[ESP107](IP) - display/set AP IP",
    "[ESP108](Chanel) - display/set AP chanel",
    "[ESP109](State) - display/set sta rejoin from setup fallback which can "
    "be ON, OFF",
    "[ESP110](State) - display/set radio state which can be BT, WIFI-STA, "
    "WIFI-AP, WIFI-SETUP, ETH-STA, OFF",
    "[ESP111](OUTPUT=PRINT)(ALL) display current IP and network informations",
    "[ESP112](Hostname) - display/set Hostname",
    "[ESP114](State) - display/set boot Network state which can be ON, OFF",
    "[ESP115](State) - display/set immediate Network state which can be ON, "
    "OFF",
    "[ESP120](State) - display/set HTTP state which can be ON, OFF",
    "[ESP121](Port) - display/set HTTP port ",
    "[ESP130](State) - display/set Telnet state which can be ON, OFF",
    "[ESP131](Port) - display/set Telnet port",
    "[ESP132](State) - display/set Raw telnet state which can be ON, OFF, "
    "CLOSE",
    "[ESP133](Port) - display/set Raw telnet port",
    "[ESP150](delay=time) (verbose=ON/OFF)- display/set boot delay in ms / "
    "Verbose boot",
    "[ESP160](State) - display/set WebSocket state which can be ON, OFF, CLOSE",
    "[ESP161](Port) - display/set WebSocket port",
    "[ESP220] - Show used pins",
    "[ESP290](delay in ms) - do a pause",
    "[ESP400] - display ESP3D settings in JSON",
    "[ESP401]P=(position) T=(type) V=(value) - Set specific setting",
    "[ESP410]display available AP list (limited to 30) in plain/JSON",
    "[ESP420]display ESP3D current status in plain/JSON",
    "[ESP444](Cmd) - set ESP3D state (RESET/RESTART)",
    "[ESP450]display ESP3D list on network",
    "[ESP500]display authentication level",
    "[ESP510](timeout) - set/display session time out",
    "[ESP550](password) - change admin password",
    "[ESP555](password) - change user password",
    "[ESP800](time=YYYY-MM-DDTHH:mm:ss)(version=3.0.0-a11)(setup=0/1) - "
    "display FW Informations /set time",
    "[ESP900](ENABLE/DISABLE) - display/set serial state",
    "[ESP901]<BAUD RATE> - display/set serial baud rate",
};
const uint cmdlist[] = {
    0,
    100, 101,
    102, 103,
    104,
    105, 106, 107, 108, 109,
    110,
    111,
    112, 114, 115,
    120, 121,
    130, 131,
    132, 133,
    150,
    160, 161,
    220,
    290,
     400, 401,
    410,
    420, 444,
    450,
    500, 510, 550, 555,
    800,
    900, 901,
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
  const uint cmdlistNb = sizeof(cmdlist) / sizeof(uint);
  bool json = hasTag(msg, cmd_params_pos, "json");
  if (cmdNb != cmdlistNb) {
    esp3d_log("Help corrupted: %d vs %d", cmdNb, cmdlistNb);
    msg->type = ESP3DMessageType::unique;
    if (!dispatch(msg, "Help corrupted")) {
      esp3d_log_e("Error sending command to clients");
    }
    return;
  }
  tmpstr = get_clean_param(msg, cmd_params_pos);
  if (tmpstr.length() == 0) {
    // use msg for first answer
    if (json) {
      tmpstr = "{\"cmd\":\"0\",\"status\":\"ok\",\"data\":[";
    } else {
      tmpstr = "[List of ESP3D commands]\n";
    }
    msg->type = ESP3DMessageType::head;
    if (!dispatch(msg, tmpstr.c_str())) {
      esp3d_log_e("Error sending command to clients");
      return;
    }
    yield();
    for (uint i = 0; i < cmdNb; i++) {
      if (json) {
        tmpstr = "{\"id\":\"";
        tmpstr += String(cmdlist[i]);
        tmpstr += "\",\"help\":\"";
        tmpstr += help[i];
        tmpstr += "\"}";
        if (i < cmdNb - 1 && (cmdNb - 1) > 0) {
          tmpstr += ",";
        }
      } else {
        tmpstr = help[i];
        tmpstr += "\n";
      }

      if (!dispatch(tmpstr.c_str(), target, requestId,
                    ESP3DMessageType::core)) {
        esp3d_log_e("Error sending answer to clients");
        return;
      }
      esp3d_log("Help sent: %d", i);

      yield();
    }

    if (json) {
      if (!dispatch("]}", target, requestId, ESP3DMessageType::tail)) {
        esp3d_log_e("Error sending answer to clients");
        return;
      }
    } else {
      if (!dispatch("ok\n", target, requestId, ESP3DMessageType::tail)) {
        esp3d_log_e("Error sending answer to clients");
        return;
      }
    }
  } else {
    uint cmdval = atoi(tmpstr.c_str());
    for (uint i = 0; i < cmdNb; i++) {
      if (cmdlist[i] == cmdval) {
        if (json) {
          tmpstr = "{\"cmd\":\"0\",\"status\":\"ok\",\"data\":{\"id\":\"";
          tmpstr += String(cmdval);
          tmpstr += "\",\"help\":\"";
          tmpstr += help[i];
          tmpstr += "\"}}";
        } else {
          tmpstr = help[i];
          tmpstr += "\n";
        }
        msg->type = ESP3DMessageType::unique;
        if (!dispatch(msg, tmpstr.c_str())) {
          return;
        }
        return;
      }
    }
    if (json) {
      tmpstr =
          "{\"cmd\":\"0\",\"status\":\"error\",\"data\":\"This command is not "
          "supported: ";
      tmpstr += String(cmdval);
      tmpstr += "\"}";
    } else {
      tmpstr = "This command is not supported: ";
      tmpstr += String(cmdval);
      tmpstr += "\n";
    }
    msg->type = ESP3DMessageType::unique;
    if (!dispatch(msg, tmpstr.c_str())) {
      return;
    }
  }
}
