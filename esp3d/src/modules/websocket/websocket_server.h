/*
  websocket_server.h -  websocket functions class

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

#include "../../core/esp3d_message.h"
#define TXBUFFERSIZE 1200
#define RXBUFFERSIZE 256
#define FLUSHTIMEOUT 500
// heartbeat: client is closed after WS_PONG_MAX_MISSED pings without pong
#define WS_PING_INTERVAL 5000
#define WS_PONG_TIMEOUT 3000
#define WS_PONG_MAX_MISSED 2
// /wsdata binary protocol V1 (docs/specs/websockets_protocol_V1.md)
#define ESP3D_WS_PROTOCOL_VERSION 1
// data bytes per DP packet (download), recommended size for UP (upload)
#define ESP3D_WS_TRANSFER_PACKET_SIZE 1024
// active transfer aborted when its owner sends no binary frame meanwhile
#define ESP3D_WS_TRANSFER_TIMEOUT_MS 30000
// max length of the transfer target (path + '/' + name)
#define ESP3D_WS_TRANSFER_MAX_PATH 511
class WebSocketsServer;
class WebSocket_Server {
 public:
  WebSocket_Server(const char *protocol = "arduino",
                   ESP3DClientType type = ESP3DClientType::websocket);
  ~WebSocket_Server();
  size_t writeBytes(const uint8_t *buffer, size_t size);
  bool begin(uint16_t port = 0);
  uint16_t port() { return _port; }
  void end();
  int available();
  int availableForWrite();
  bool pushMSG(const char *data);
  bool pushMSG(uint num, const char *data);
  bool dispatch(ESP3DMessage *message);
  void flush(void);
  void handle();
  operator bool() const;
  void set_currentID(uint8_t current_id);
  uint8_t get_currentID();
  void closeClients();
  void disconnect(uint8_t num);
  void enableOnly(uint num);
  bool started() { return _started; }
  void push2RXbuffer(uint8_t *sbuf, size_t len);
  const char *getProtocol() { return _protocol.c_str(); }
  uint16_t getPort() { return _port; }
  void initAuthentication();
  void setAuthentication(ESP3DAuthenticationLevel auth) { _auth = auth; }
  ESP3DAuthenticationLevel getAuthentication();
  bool isConnected();
  bool hasOtherClient(uint8_t num);
  void handleV1Binary(uint8_t num, uint8_t *payload, size_t length);
  // abort the active transfer: file closed, file system released, partial
  // upload removed
  void closeTransfer();

 private:
  ESP3DClientType _type;
  ESP3DAuthenticationLevel _auth;
  bool _started;
  uint16_t _port;
  uint32_t _lastTXflush;
  uint32_t _lastRXflush;
  WebSocketsServer *_websocket_server;
  String _protocol;
  uint8_t _TXbuffer[TXBUFFERSIZE];
  uint16_t _TXbufferSize;
  uint8_t _current_id;
  void flushTXbuffer();
  void flushRXbuffer();
  void flushRXChar(char c);
  void flushRXData(const uint8_t* data, size_t size, ESP3DMessageType type);
  uint8_t *_RXbuffer;
  uint16_t _RXbufferSize;
};

extern WebSocket_Server websocket_terminal_server;

extern WebSocket_Server websocket_data_server;
#endif  //_WEBSOCKET_SERVER_H_
