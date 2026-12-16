/*
  esp3d_log.cpp -  log esp3d functions class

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

#include "../include/esp3d_config.h"

#if defined(ESP_LOG_FEATURE)

#ifndef LOG_ESP3D_BAUDRATE
#define LOG_ESP3D_BAUDRATE 115200
#endif  // LOG_ESP3D_BAUDRATE

#if ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL0
#define LOG_OUTPUT_SERIAL Serial
#elif ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL1
// Serial1 is TX only, on GPIO2
#define LOG_OUTPUT_SERIAL Serial1
#else
#error ESP_LOG_FEATURE must be LOG_OUTPUT_SERIAL0 or LOG_OUTPUT_SERIAL1
#endif

void esp3d_logf(uint8_t level, const char* format, ...) {
  (void)level;
  if (!LOG_OUTPUT_SERIAL.availableForWrite()) return;
  char default_buffer[64];
  char* buffer_ptr = default_buffer;
  va_list arg;
  va_start(arg, format);
  size_t len = vsnprintf(NULL, 0, format, arg);
  va_end(arg);
  if (len >= sizeof(default_buffer)) {
    buffer_ptr = (char*)malloc(len + 1);
    if (buffer_ptr == NULL) {
      return;
    }
  }
  va_start(arg, format);
  vsnprintf(buffer_ptr, len + 1, format, arg);
  va_end(arg);
  LOG_OUTPUT_SERIAL.write((uint8_t*)buffer_ptr, len);
  LOG_OUTPUT_SERIAL.flush();
  if (buffer_ptr != default_buffer) {
    free(buffer_ptr);
  }
}

#endif  // ESP_LOG_FEATURE

void esp3d_log_init() {
#if defined(ESP_LOG_FEATURE)
  LOG_OUTPUT_SERIAL.begin(LOG_ESP3D_BAUDRATE);
#endif  // ESP_LOG_FEATURE
}
