/*
  websocket_server.cpp - WebSocket bridge to the UART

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

#include "websocket_server.h"

#include <WebSocketsServer.h>

#include "../../core/esp3d_settings.h"
#include "../../include/esp3d_config.h"
#include "../bridge/uart_bridge.h"

// heartbeat: a client that misses WS_PONG_MAX_MISSED pongs is closed and
// frees the UART
#define WS_PING_INTERVAL 5000
#define WS_PONG_TIMEOUT 3000
#define WS_PONG_MAX_MISSED 2

WebSocket_Server websocket_data_server;

static void handleEvent(uint8_t num, WStype_t type, uint8_t* payload,
                        size_t length) {
  websocket_data_server.onEvent(num, type, payload, length);
}

WebSocket_Server::~WebSocket_Server() { end(); }

bool WebSocket_Server::begin() {
  end();
  if (ESP3DSettings::readByte(ESP_WEBSOCKET_ON) != 1) {
    return true;
  }
  _port = ESP3DSettings::readUint32(ESP_WEBSOCKET_PORT);
  _server = new WebSocketsServer(_port, "", "arduino");
  if (!_server) {
    return false;
  }
  _server->begin();
  _server->onEvent(handleEvent);
  _server->enableHeartbeat(WS_PING_INTERVAL, WS_PONG_TIMEOUT,
                           WS_PONG_MAX_MISSED);
  _started = true;
  return true;
}

void WebSocket_Server::end() {
  closeClients();
  if (_server) {
    _server->close();
    delete _server;
    _server = nullptr;
  }
  _started = false;
  _port = 0;
}

void WebSocket_Server::closeClients() {
  if (_server) {
    _server->disconnect();
  }
  _client = NO_CLIENT;
  uart_bridge.release(BridgeClient::websocket);
}

bool WebSocket_Server::isConnected() {
  return _started && _client != NO_CLIENT;
}

const char* WebSocket_Server::clientIPAddress() {
  static String res;
  res = isConnected() ? _server->remoteIP(_client).toString() : "0.0.0.0";
  return res.c_str();
}

size_t WebSocket_Server::write(const uint8_t* buffer, size_t size) {
  if (!isConnected() || size == 0) {
    return 0;
  }
  return _server->sendBIN(_client, buffer, size) ? size : 0;
}

void WebSocket_Server::onEvent(uint8_t num, uint8_t type, uint8_t* payload,
                               size_t length) {
  switch ((WStype_t)type) {
    case WStype_CONNECTED:
      if (isConnected()) {
        _server->sendTXT(num, "error: another client is already connected");
        _server->disconnect(num);
      } else if (!uart_bridge.claim(BridgeClient::websocket)) {
        String reason = "error: the UART is in use by ";
        reason += uart_bridge.ownerName();
        _server->sendTXT(num, reason.c_str());
        _server->disconnect(num);
      } else {
        _client = num;
      }
      break;
    case WStype_DISCONNECTED:
      if (num == _client) {
        _client = NO_CLIENT;
        uart_bridge.release(BridgeClient::websocket);
      }
      break;
    case WStype_TEXT:
    case WStype_BIN:
      if (num == _client) {
        uart_bridge.toUart(BridgeClient::websocket, payload, length);
      }
      break;
    default:
      break;
  }
}

void WebSocket_Server::handle() {
  if (_started) {
    _server->loop();
  }
}
