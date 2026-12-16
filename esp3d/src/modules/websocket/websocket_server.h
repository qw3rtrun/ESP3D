/*
  websocket_server.h - WebSocket bridge to the UART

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

#ifndef _WEBSOCKET_SERVER_H_
#define _WEBSOCKET_SERVER_H_

#include <Arduino.h>

class WebSocketsServer;

// WebSocket server (ws://<board>:<port>/) for the UART bridge: one client.
// Text and binary frames from the client go to the UART as they are; UART
// bytes come back in binary frames. Nothing is parsed.
class WebSocket_Server {
 public:
  ~WebSocket_Server();
  bool begin();
  void end();
  void handle();
  bool started() { return _started; }
  bool isConnected();
  uint16_t port() { return _port; }
  const char* clientIPAddress();
  size_t write(const uint8_t* buffer, size_t size);
  void closeClients();
  // event handler of the library
  void onEvent(uint8_t num, uint8_t type, uint8_t* payload, size_t length);

 private:
  static const uint8_t NO_CLIENT = 0xFF;
  bool _started = false;
  uint16_t _port = 0;
  uint8_t _client = NO_CLIENT;
  WebSocketsServer* _server = nullptr;
};

extern WebSocket_Server websocket_data_server;

#endif  //_WEBSOCKET_SERVER_H_
