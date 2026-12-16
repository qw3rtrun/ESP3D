/*
  serial_service.h - UART of the bridge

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

#ifndef _SERIAL_SERVICES_H
#define _SERIAL_SERVICES_H

#include <Arduino.h>

// The UART the bridge talks to: Serial (UART0) with the baud rate, framing
// and pins of the settings. Bytes only, nothing is parsed.
class ESP3DSerialService final {
 public:
  bool begin();
  void end();
  // restart with the current settings (baud rate, framing, pins)
  bool applySettings();
  bool started() { return _started; }
  uint32_t baudRate() { return _baudRate; }
  uint8_t framing() { return _framing; }
  uint8_t pins() { return _pins; }
  const char* pinsLabel();
  int available();
  size_t read(uint8_t* buffer, size_t size);
  size_t write(const uint8_t* buffer, size_t size);
  void flush();

 private:
  bool _started = false;
  uint32_t _baudRate = 0;
  uint8_t _framing = 0;
  uint8_t _pins = 0;
};

extern ESP3DSerialService esp3d_serial_service;

#endif  //_SERIAL_SERVICES_H
