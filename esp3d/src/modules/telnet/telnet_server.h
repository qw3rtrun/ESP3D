/*
  telnet_server.h - raw TCP bridge to the UART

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

#ifndef _TELNET_SERVER_H
#define _TELNET_SERVER_H

#include <WiFiClient.h>
#include <WiFiServer.h>

// Raw TCP server (telnet port) for the UART bridge: one client, bytes as
// they are, no telnet negotiation, no welcome text, no commands.
class Telnet_Server {
 public:
  ~Telnet_Server();
  bool begin();
  void end();
  void handle();
  bool started() { return _started; }
  bool isConnected();
  const char* clientIPAddress();
  uint16_t port() { return _port; }
  size_t write(const uint8_t* buffer, size_t size);
  void closeClient();

 private:
  void refuse(WiFiClient& client, const char* reason);
  bool _started = false;
  WiFiServer* _server = nullptr;
  WiFiClient _client;
  uint16_t _port = 0;
};

extern Telnet_Server telnet_server;

#endif  //_TELNET_SERVER_H
