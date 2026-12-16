/*
  esp3d_message.h -  output functions class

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

#pragma once

#include "../include/esp3d_config.h"
#include "../modules/authentication/authentication_level_types.h"
#include "esp3d_client_types.h"

enum class ESP3DMessageType : uint8_t { head, core, tail, unique };

// For an answer to HTTP, code is the status to send (0 = 200)
union ESP3DRequest {
  uint id;
  uint code;
};

struct ESP3DMessage {
  uint8_t* data;
  size_t size;
  ESP3DClientType origin;
  ESP3DClientType target;
  ESP3DAuthenticationLevel authentication_level;
  ESP3DRequest request_id;
  ESP3DMessageType type;
};

class ESP3DMessageManager final {
 public:
  ESP3DMessage* newMsg(ESP3DClientType origin, ESP3DClientType target,
                       ESP3DAuthenticationLevel authentication_level =
                           ESP3DAuthenticationLevel::guest);
  ESP3DMessage* newMsg(ESP3DClientType origin, ESP3DClientType target,
                       const uint8_t* data, size_t length,
                       ESP3DAuthenticationLevel authentication_level =
                           ESP3DAuthenticationLevel::guest);
  bool deleteMsg(ESP3DMessage* message);
  bool setDataContent(ESP3DMessage* msg, const uint8_t* data, size_t length);
};

extern ESP3DMessageManager esp3d_message_manager;
