/*
  uart_bridge.cpp - one network client <-> UART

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

#include "uart_bridge.h"

#include "../../include/esp3d_config.h"
#include "../serial/serial_service.h"
#include "../telnet/telnet_server.h"
#include "../websocket/websocket_server.h"

// longest wait before UART bytes are sent to the client
#define BRIDGE_BATCH_MS 5

UartBridge uart_bridge;

const char* UartBridge::clientName(BridgeClient client) {
  switch (client) {
    case BridgeClient::telnet:
      return "telnet";
    case BridgeClient::websocket:
      return "websocket";
    default:
      return "none";
  }
}

bool UartBridge::claim(BridgeClient client) {
  if (_owner != BridgeClient::none && _owner != client) {
    return false;
  }
  if (_owner != client) {
    esp3d_log("UART taken by %s", clientName(client));
    _owner = client;
    // what the UART sent before belongs to nobody
    _size = 0;
  }
  return true;
}

void UartBridge::release(BridgeClient client) {
  if (_owner == client) {
    esp3d_log("UART released by %s", clientName(client));
    _owner = BridgeClient::none;
    _size = 0;
  }
}

size_t UartBridge::toUart(BridgeClient client, const uint8_t* data,
                          size_t size) {
  if (client != _owner || size == 0) {
    return 0;
  }
  size_t sent = esp3d_serial_service.write(data, size);
  _toUart += sent;
  return sent;
}

void UartBridge::handle() {
  int available = esp3d_serial_service.available();
  while (available > 0) {
    if (_size == 0) {
      _firstByteAt = millis();
    }
    size_t room = sizeof(_buffer) - _size;
    size_t count = esp3d_serial_service.read(
        _buffer + _size, (size_t)available < room ? available : room);
    if (count == 0) {
      break;
    }
    _fromUart += count;
    _size += count;
    if (_size == sizeof(_buffer)) {
      flush();
    }
    available = esp3d_serial_service.available();
  }
  if (_size > 0 && millis() - _firstByteAt >= BRIDGE_BATCH_MS) {
    flush();
  }
}

void UartBridge::flush() {
  switch (_owner) {
    case BridgeClient::telnet:
      telnet_server.write(_buffer, _size);
      break;
    case BridgeClient::websocket:
      websocket_data_server.write(_buffer, _size);
      break;
    default:
      // no client: dropped
      break;
  }
  _size = 0;
}
