/*
  esp3d_sanity.h - esp3d sanity check functions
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

#if !defined(ARDUINO_ARCH_ESP8266)
#error This firmware is for ESP8266 / ESP8285 only
#endif

#if defined(ESP_LOG_FEATURE)
// always displayed: a log build must not be deployed
#warning ESP_LOG_FEATURE is enabled: development build, do not deploy
#if ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL0
#warning The log shares Serial with the UART bridge
#endif
#if ESP_LOG_FEATURE == LOG_OUTPUT_SERIAL2 || ESP_LOG_FEATURE == LOG_OUTPUT_USB_CDC
#error ESP8266 has no Serial2 or USB-CDC for the log
#endif
#endif  // ESP_LOG_FEATURE
