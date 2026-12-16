/*
  esp3d_client_types

  Copyright (c) 2022 Luc Lebosse. All rights reserved.

  This code is free software; you can redistribute it and/or
  modify it under the terms of the GNU Lesser General Public
  License as published by the Free Software Foundation; either
  version 2.1 of the License, or (at your option) any later version.

  This code is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
  Lesser General Public License for more details.

  You should have received a copy of the GNU Lesser General Public
  License along with this library; if not, write to the Free Software
  Foundation, Inc., 51 Franklin St, Fifth Floor, Boston, MA  02110-1301  USA
*/

#pragma once

#include <stdio.h>

#ifdef __cplusplus
extern "C" {
#endif

// Who sends or receives an ESP3DMessage: in ESP3D minimal only the answers
// of [ESPxxx] commands travel as messages, to the HTTP request that asked.
enum class ESP3DClientType : uint8_t {
  no_client = 0,
  http,
  command,  // origin only
  system,   // origin only
};

#ifdef __cplusplus
}  // extern "C"
#endif
