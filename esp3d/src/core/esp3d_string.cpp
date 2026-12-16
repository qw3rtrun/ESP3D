/*
  esp3d_string.cpp - esp3d strings helpers

  Copyright (c) 2023 Luc Lebosse. All rights reserved.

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
#include "esp3d_string.h"

#include <Arduino.h>

#include "../include/esp3d_config.h"

const char* esp3d_string::jsonEscape(const char* s) {
  static String tmp;
  tmp = "";
  for (; *s; s++) {
    char c = *s;
    if (c == '"' || c == '\\') {
      tmp += '\\';
      tmp += c;
    } else if ((uint8_t)c < 0x20) {
      char buf[7];
      snprintf(buf, sizeof(buf), "\\u%04x", (uint8_t)c);
      tmp += buf;
    } else {
      tmp += c;
    }
  }
  return tmp.c_str();
}

// with two decimals, in integers: float formatting would pull printf's float
// code into the image
const char* esp3d_string::formatBytes(uint32_t bytes) {
  static char res[16];
  if (bytes < 1024) {
    snprintf(res, sizeof(res), "%u B", (unsigned)bytes);
    return res;
  }
  const char* unit = "KB";
  uint32_t div = 1024;
  if (bytes >= 1024UL * 1024 * 1024) {
    unit = "GB";
    div = 1024UL * 1024 * 1024;
  } else if (bytes >= 1024UL * 1024) {
    unit = "MB";
    div = 1024UL * 1024;
  }
  uint32_t hundredths = ((uint64_t)bytes * 100 + div / 2) / div;
  snprintf(res, sizeof(res), "%u.%02u %s", (unsigned)(hundredths / 100),
           (unsigned)(hundredths % 100), unit);
  return res;
}

bool esp3d_string::isPrintableChar(char ch) {
  int c = static_cast<int>(ch);
  if (c == '\t' || c == '\r' || (c >= ' ' && c <= '~') || c >= 128) {
    return true;
  }
  return false;
}
