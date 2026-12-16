/*
  uart_bridge.h - one network client <-> UART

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

#ifndef _UART_BRIDGE_H
#define _UART_BRIDGE_H

#include <Arduino.h>

// The network clients that can hold the UART
enum class BridgeClient : uint8_t { none = 0, telnet, websocket };

// Transparent bridge between the UART and one network client at a time:
// bytes go both ways as they are, nothing is parsed or added. Whoever
// claims the UART first keeps it until it releases it; UART output with no
// client is dropped.
class UartBridge final {
 public:
  // take the UART for client: false if another client holds it
  bool claim(BridgeClient client);
  void release(BridgeClient client);
  BridgeClient owner() { return _owner; }
  const char* ownerName() { return clientName(_owner); }
  static const char* clientName(BridgeClient client);
  // bytes from the owner to the UART
  size_t toUart(BridgeClient client, const uint8_t* data, size_t size);
  // UART to the owner: call from the main loop
  void handle();
  uint32_t bytesToUart() { return _toUart; }
  uint32_t bytesFromUart() { return _fromUart; }

 private:
  void flush();
  BridgeClient _owner = BridgeClient::none;
  // UART output is batched: sent when the buffer is full or after
  // BRIDGE_BATCH_MS, so a byte stream does not become one packet per byte
  uint8_t _buffer[512];
  size_t _size = 0;
  uint32_t _firstByteAt = 0;
  uint32_t _toUart = 0;
  uint32_t _fromUart = 0;
};

extern UartBridge uart_bridge;

#endif  //_UART_BRIDGE_H
