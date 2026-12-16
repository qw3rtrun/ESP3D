/*
  telnet_server.cpp - raw TCP bridge to the UART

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

#include "telnet_server.h"

#include "../../core/esp3d_settings.h"
#include "../../include/esp3d_config.h"
#include "../bridge/uart_bridge.h"

// TCP keepalive (s, s, count): a client gone without closing frees the UART
#define TELNET_KEEPALIVE_IDLE 10
#define TELNET_KEEPALIVE_INTERVAL 5
#define TELNET_KEEPALIVE_COUNT 2

Telnet_Server telnet_server;

Telnet_Server::~Telnet_Server() { end(); }

bool Telnet_Server::begin() {
  end();
  if (ESP3DSettings::readByte(ESP_TELNET_ON) != 1) {
    return true;
  }
  _port = ESP3DSettings::readUint32(ESP_TELNET_PORT);
  _server = new WiFiServer(_port);
  if (!_server) {
    return false;
  }
  _server->setNoDelay(true);
  _server->begin();
  _started = true;
  return true;
}

void Telnet_Server::end() {
  closeClient();
  if (_server) {
    _server->stop();
    delete _server;
    _server = nullptr;
  }
  _started = false;
  _port = 0;
}

void Telnet_Server::closeClient() {
  if (_client) {
    _client.stop();
  }
  uart_bridge.release(BridgeClient::telnet);
}

// sent to a client that cannot have the UART, never to the UART
void Telnet_Server::refuse(WiFiClient& client, const char* reason) {
  client.write((const uint8_t*)reason, strlen(reason));
  client.stop();
}

bool Telnet_Server::isConnected() {
  return _started && _client && _client.connected();
}

const char* Telnet_Server::clientIPAddress() {
  static String res;
  res = isConnected() ? _client.remoteIP().toString() : "0.0.0.0";
  return res.c_str();
}

size_t Telnet_Server::write(const uint8_t* buffer, size_t size) {
  return isConnected() ? _client.write(buffer, size) : 0;
}

void Telnet_Server::handle() {
  if (!_started) {
    return;
  }
  if (_client && !_client.connected()) {
    closeClient();
  }
  while (_server->hasClient()) {
    WiFiClient incoming = _server->accept();
    if (isConnected()) {
      refuse(incoming, "error: another client is already connected\r\n");
    } else if (!uart_bridge.claim(BridgeClient::telnet)) {
      String reason = "error: the UART is in use by ";
      reason += uart_bridge.ownerName();
      reason += "\r\n";
      refuse(incoming, reason.c_str());
    } else {
      _client = incoming;
      _client.setNoDelay(true);
      _client.keepAlive(TELNET_KEEPALIVE_IDLE, TELNET_KEEPALIVE_INTERVAL,
                        TELNET_KEEPALIVE_COUNT);
    }
  }
  if (!isConnected()) {
    return;
  }
  uint8_t buffer[256];
  int available = _client.available();
  while (available > 0) {
    size_t count = _client.read(buffer, (size_t)available < sizeof(buffer)
                                            ? available
                                            : sizeof(buffer));
    if (count == 0) {
      break;
    }
    uart_bridge.toUart(BridgeClient::telnet, buffer, count);
    available = _client.available();
  }
}
