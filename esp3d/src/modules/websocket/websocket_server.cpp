/*
  websocket_server.cpp -  websocket functions class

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

#include "../../include/esp3d_config.h"


#include <WebSocketsServer.h>

#include "../../core/esp3d_commands.h"
#include "../../core/esp3d_message.h"
#include "../../core/esp3d_settings.h"
#include "../../core/esp3d_string.h"
#include "../authentication/authentication_service.h"
#include "websocket_server.h"

WebSocket_Server websocket_terminal_server("webui-v3",
                                           ESP3DClientType::webui_websocket);
WebSocket_Server websocket_data_server("esp3d-v1", ESP3DClientType::websocket);
bool WebSocket_Server::pushMSG(const char *data) {
  if (_websocket_server) {
    esp3d_log_d("[%u]Broadcast %s", _current_id, data);
    return _websocket_server->broadcastTXT(data);
  }
  return false;
}

void WebSocket_Server::enableOnly(uint num) {
  // some sanity check
  if (_websocket_server) {
    for (uint8_t i = 0; i < WEBSOCKETS_SERVER_CLIENT_MAX; i++)
      if (i != num && _websocket_server->clientIsConnected(i)) {
        _websocket_server->disconnect(i);
      }
  }
}

bool WebSocket_Server::dispatch(ESP3DMessage *message) {
  if (!message || !_started) {
    return false;
  }
  if (message->size > 0 && message->data) {
    size_t sentcnt = writeBytes(message->data, message->size);
    if (sentcnt != message->size) {
      return false;
    }
    esp3d_message_manager.deleteMsg(message);
    return true;
  }
  return false;
}

bool WebSocket_Server::pushMSG(uint num, const char *data) {
  if (_websocket_server) {
    esp3d_log_d("[%u]Send %s", num, data);
    return _websocket_server->sendTXT(num, data);
  }
  return false;
}

bool WebSocket_Server::isConnected() {
  if (_websocket_server) {
    return _websocket_server->connectedClients() > 0;
  }
  return false;
}

bool WebSocket_Server::hasOtherClient(uint8_t num) {
  if (_websocket_server) {
    for (uint8_t i = 0; i < WEBSOCKETS_SERVER_CLIENT_MAX; i++) {
      if (i != num && _websocket_server->clientIsConnected(i)) {
        return true;
      }
    }
  }
  return false;
}

void WebSocket_Server::closeClients() {
  if (_websocket_server) {
    _websocket_server->disconnect();
  }
}

void WebSocket_Server::disconnect(uint8_t num) {
  if (_websocket_server) {
    _websocket_server->disconnect(num);
  }
}
// Events for Websocket bridge
void handle_Websocket_Server_Event(uint8_t num, uint8_t type, uint8_t *payload,
                                   size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      esp3d_log_d("[%u] Disconnected! port %d", num,
                websocket_data_server.port());
      // only the active client owns the authentication and the transfer
      if (num == websocket_data_server.get_currentID()) {
        websocket_data_server.closeTransfer();
        websocket_data_server.initAuthentication();
      }
      break;
    case WStype_CONNECTED: {
      // only one client at a time, dead connections are closed by heartbeat
      if (websocket_data_server.hasOtherClient(num)) {
        esp3d_log_e("[%u] Refused, another client is connected port %d", num,
                    websocket_data_server.port());
        websocket_data_server.pushMSG(
            num, "error: another client is already connected\n");
        websocket_data_server.disconnect(num);
        break;
      }
      websocket_data_server.set_currentID(num);
      websocket_data_server.initAuthentication();
      esp3d_log_d("[%u] Connected! port %d, %s", num,
                websocket_data_server.port(), payload);
      // one welcome frame (protocol V1), with the server firmware name
      websocket_data_server.pushMSG(
          num, "Welcome to ESP3D V" FW_VERSION
               ", please enter a command with credentials.\n");
    } break;
    case WStype_TEXT:
      if (num != websocket_data_server.get_currentID()) {
        break;
      }
      esp3d_log_d("[%u] get Text: %s port %d", num, payload,
                websocket_data_server.port());
      websocket_data_server.push2RXbuffer(payload, length);
      break;
    case WStype_BIN:
      if (num != websocket_data_server.get_currentID()) {
        break;
      }
      esp3d_log_d("[%u] get binary length: %u port %d", num, length,
                websocket_data_server.port());
      // binary frames are activity too (long uploads must not expire)
      esp3d_commands.checkStreamSessionExpiry(ESP3DClientType::websocket);
      esp3d_commands.touchStreamClient(ESP3DClientType::websocket);
      websocket_data_server.handleV1Binary(num, payload, length);
      break;
    default:
      break;
  }
}
// WebUI session of the terminal socket, from the handshake cookie
static String terminal_pending_session;
static String terminal_session;

// true if the session of the terminal socket ended: socket is closed
static bool terminal_session_revoked(uint8_t num) {
  if (AuthenticationService::isValidSession(terminal_session.c_str())) {
    return false;
  }
  esp3d_log("[%u] Session not valid, close terminal socket", num);
  websocket_terminal_server.disconnect(num);
  return true;
}

// Events for Websocket used in WebUI for events and serial bridge
void handle_Websocket_Terminal_Event(uint8_t num, uint8_t type,
                                     uint8_t *payload, size_t length) {
  (void)payload;
  (void)length;
  String msg;
  switch (type) {
    case WStype_DISCONNECTED:
      esp3d_log_d("[%u] Socket Disconnected port %d!", num,
                websocket_terminal_server.port());
      break;
    case WStype_CONNECTED: {
      esp3d_log_d("[%u] Connected! port %d, %s", num,
                websocket_terminal_server.port(), (const char *)payload);
      terminal_session = terminal_pending_session;
      msg = "currentID:" + String(num);
      // send message to client
      websocket_terminal_server.set_currentID(num);
      websocket_terminal_server.pushMSG(num, msg.c_str());
      msg = "activeID:" + String(num);
      websocket_terminal_server.pushMSG(msg.c_str());
      websocket_terminal_server.enableOnly(num);
      esp3d_log_d("[%u] Socket connected port %d", num,
                websocket_terminal_server.port());
    } break;
    case WStype_TEXT:
      // we do not expect any input but the WebUI heartbeat PING, always
      // answered: PING:<time left>:<time out> for the session of the socket
      // (read only, the session is refreshed by HTTP requests only), or
      // PONG:<server millis> when there is no session time to report
      msg = (const char *)payload;
      if (msg.startsWith("PING")) {
        String response;
        if (msg.startsWith("PING:") &&
            AuthenticationService::getSessionTimeout() != 0) {
          response = "PING:" + String(AuthenticationService::getSessionRemaining(
                                   terminal_session.c_str()));
          response += ":" + String(AuthenticationService::getSessionTimeout());
        } else
        {
          response = "PONG:" + String(millis());
        }
        websocket_terminal_server.pushMSG(num, response.c_str());
      }
      // any data received: check the session is still valid (after the ping
      // answer, so the WebUI gets the remaining time 0)
      terminal_session_revoked(num);
        // esp3d_log_d("[IGNORED][%u] get Text: %s  port %d", num, payload,
        // websocket_terminal_server.port());
      break;
    case WStype_BIN:
      // any data received: check the session is still valid
      terminal_session_revoked(num);
      // we do not expect any input
      // esp3d_log_d("[IGNORED][%u] get binary length: %u  port %d", num,
      // length, websocket_terminal_server.port());
      break;
    default:
      break;
  }
}
// Check the WebUI session cookie during terminal websocket handshake
bool validate_Terminal_Header(String headerName, String headerValue) {
  if (!headerName.equalsIgnoreCase("Cookie")) {
    return true;
  }
  int pos = headerValue.indexOf("ESPSESSIONID=");
  if (pos == -1) {
    esp3d_log_e("Terminal websocket refused: no session cookie");
    return false;
  }
  int pos2 = headerValue.indexOf(";", pos);
  String sessionID = headerValue.substring(pos + strlen("ESPSESSIONID="),
                                           pos2 == -1 ? headerValue.length()
                                                      : (unsigned int)pos2);
  sessionID.trim();
  if (!AuthenticationService::isValidSession(sessionID.c_str())) {
    esp3d_log_e("Terminal websocket refused: invalid session");
    return false;
  }
  terminal_pending_session = sessionID;
  return true;
}

int WebSocket_Server::available() { return _RXbufferSize; }
int WebSocket_Server::availableForWrite() {
  return TXBUFFERSIZE - _TXbufferSize;
}
WebSocket_Server::WebSocket_Server(const char *protocol, ESP3DClientType type) {
  _websocket_server = nullptr;
  _started = false;
  _port = 0;
  _current_id = 0;
  _RXbuffer = nullptr;
  _RXbufferSize = 0;
  _protocol = protocol;
  _type = type;
  initAuthentication();
}
WebSocket_Server::~WebSocket_Server() { end(); }
bool WebSocket_Server::begin(uint16_t port) {
  end();
  if (port == 0) {
    _port = ESP3DSettings::readUint32(ESP_HTTP_PORT) + 1;
  } else {
    _port = port;
    if (ESP3DSettings::readByte(ESP_WEBSOCKET_ON) == 0) {
      return true;
    }
  }
  _websocket_server = new WebSocketsServer(_port, "", _protocol.c_str());
  if (_websocket_server) {
    _websocket_server->begin();
    if (port == 0) {
      _websocket_server->onEvent(handle_Websocket_Terminal_Event);
      // handshake needs a valid WebUI session cookie
      const char *mandatoryHeaders[] = {"Cookie"};
      _websocket_server->onValidateHttpHeader(validate_Terminal_Header,
                                              mandatoryHeaders, 1);
      _websocket_server->enableHeartbeat(WS_PING_INTERVAL, WS_PONG_TIMEOUT,
                                         WS_PONG_MAX_MISSED);
    }
    if ((port != 0) && _protocol != "log") {
      _websocket_server->onEvent(handle_Websocket_Server_Event);
      // free the single client slot if the client is dead
      _websocket_server->enableHeartbeat(WS_PING_INTERVAL, WS_PONG_TIMEOUT,
                                         WS_PONG_MAX_MISSED);
      _RXbuffer = (uint8_t *)malloc(RXBUFFERSIZE + 1);
      if (!_RXbuffer) {
        return false;
      }
    }
    _started = true;
  } else {
    end();
  }
  return _started;
}

void WebSocket_Server::end() {
  _current_id = 0;
  _TXbufferSize = 0;
  if (_RXbuffer) {
    free(_RXbuffer);
    _RXbuffer = nullptr;
  }
  _RXbufferSize = 0;
  if (_websocket_server) {
    _websocket_server->close();
    delete _websocket_server;
    _websocket_server = nullptr;
    _port = 0;
  }
  _started = false;
  closeTransfer();
  initAuthentication();
}

// abort: disconnection, session lost, CM A, timeout, error
void WebSocket_Server::closeTransfer() {
}


WebSocket_Server::operator bool() const { return _started; }

void WebSocket_Server::set_currentID(uint8_t current_id) {
  _current_id = current_id;
}
uint8_t WebSocket_Server::get_currentID() { return _current_id; }

// size_t WebSocket_Server::write(uint8_t c) { return write(&c, 1); }

size_t WebSocket_Server::writeBytes(const uint8_t *buffer, size_t size) {
  if (_started) {
    if ((buffer == nullptr) || (!_websocket_server) || (size == 0)) {
      return 0;
    }
    if (_TXbufferSize == 0) {
      _lastTXflush = millis();
    }
    // send full line
    if (_TXbufferSize + size > TXBUFFERSIZE) {
      flushTXbuffer();
    }
    if (_websocket_server->connectedClients() == 0) {
      return 0;
    }
    // need periodic check to force to flush in case of no end
    for (uint i = 0; i < size; i++) {
      // add a sanity check to avoid buffer overflow
      if (_TXbufferSize >= TXBUFFERSIZE) {
        flushTXbuffer();
      }
      _TXbuffer[_TXbufferSize] = buffer[i];
      _TXbufferSize++;
    }
    return size;
  }
  return 0;
}

void WebSocket_Server::push2RXbuffer(uint8_t *sbuf, size_t len) {
   if (!_RXbuffer || !_started || !sbuf) {
    return;
  }
  for (size_t i = 0; i < len; i++) {
    _lastRXflush = millis();
    // realtime command at the start of a line only; a TEXT frame is UTF-8, so
    // a browser sends 0x80-0xA4 as 0xC2 + the byte, realtime only when it
    // ends the frame: the 0xC2 (maybe from the previous frame) is dropped with
    // the emptied line buffer (protocol V1)
    if (esp3d_string::isLineStartRealTimeCommand(sbuf[i], _RXbuffer,
                                                 _RXbufferSize, i == len - 1)) {
      _RXbufferSize = 0;
      flushRXChar(sbuf[i]);
    } else {
      _RXbuffer[_RXbufferSize] = sbuf[i];
      _RXbufferSize++;
      // a line ends at \n or \r (protocol V1)
      if (_RXbufferSize >= RXBUFFERSIZE ||
          _RXbuffer[_RXbufferSize - 1] == '\n' ||
          _RXbuffer[_RXbufferSize - 1] == '\r') {
        flushRXbuffer();
      }
    }
  }
}

void WebSocket_Server::initAuthentication() {
  _auth = ESP3DAuthenticationLevel::guest;
}
ESP3DAuthenticationLevel WebSocket_Server::getAuthentication() { return _auth; }

void WebSocket_Server::flushRXChar(char c) {
  flushRXData((uint8_t *)&c, 1, ESP3DMessageType::realtimecmd);
}

void WebSocket_Server::flushRXbuffer() {
  _RXbuffer[_RXbufferSize] = 0x0;
  // empty / whitespace only lines are dropped for every client: no answer,
  // not forwarded, not counted as activity (protocol V1)
  bool empty = true;
  for (uint16_t i = 0; i < _RXbufferSize && empty; i++) {
    char c = _RXbuffer[i];
    empty = (c == ' ' || c == '\t' || c == '\r' || c == '\n');
  }
  if (!empty) {
    flushRXData((uint8_t *)_RXbuffer, _RXbufferSize, ESP3DMessageType::unique);
  }
  _RXbufferSize = 0;
}

void WebSocket_Server::flushRXData(const uint8_t *data, size_t size,
                                   ESP3DMessageType type) {
  if (!data || !_started) {
    return;
  }
  ESP3DMessage *message = esp3d_message_manager.newMsg(
      _type, esp3d_commands.getOutputClient(), 
      data, size, _auth);

  if (message) {
    message->type = type;
    esp3d_log_d("Process Message");
    esp3d_commands.process(message);
  } else {
    esp3d_log_e("Cannot create message");
  }
  _lastRXflush = millis();
}

void WebSocket_Server::handle() {
  ESP3DHal::wait(0);
  if (_started) {
    if (_TXbufferSize > 0) {
      if ((_TXbufferSize >= TXBUFFERSIZE) ||
          ((millis() - _lastTXflush) > FLUSHTIMEOUT)) {
        flushTXbuffer();
      }
    }
    if (_RXbufferSize > 0) {
      if ((_RXbufferSize >= RXBUFFERSIZE) ||
          ((millis() - _lastRXflush) > FLUSHTIMEOUT)) {
        flushRXbuffer();
      }
    }
    if (_websocket_server) {
      _websocket_server->loop();
    }
  }
}

void WebSocket_Server::flush(void) {
  flushTXbuffer();
  flushRXbuffer();
}

// replace invalid UTF-8 bytes by '?': a TEXT frame must be valid UTF-8 or
// the client closes the connection
static void sanitizeUtf8(uint8_t *buffer, size_t size) {
  size_t i = 0;
  while (i < size) {
    uint8_t c = buffer[i];
    size_t len = 0;
    uint8_t min2 = 0x80;
    uint8_t max2 = 0xBF;
    if (c < 0x80) {
      len = 1;
    } else if (c >= 0xC2 && c <= 0xDF) {
      len = 2;
    } else if (c >= 0xE0 && c <= 0xEF) {
      len = 3;
      if (c == 0xE0) min2 = 0xA0;
      if (c == 0xED) max2 = 0x9F;
    } else if (c >= 0xF0 && c <= 0xF4) {
      len = 4;
      if (c == 0xF0) min2 = 0x90;
      if (c == 0xF4) max2 = 0x8F;
    }
    bool valid = (len > 0) && (i + len <= size);
    for (size_t j = 1; valid && j < len; j++) {
      uint8_t cc = buffer[i + j];
      uint8_t lo = (j == 1) ? min2 : 0x80;
      uint8_t hi = (j == 1) ? max2 : 0xBF;
      if (cc < lo || cc > hi) {
        valid = false;
      }
    }
    if (valid) {
      i += len;
    } else {
      buffer[i] = '?';
      i++;
    }
  }
}

// number of bytes at the end of the buffer that start a multi-byte UTF-8
// character not complete yet (0 if none): they wait for the next frame
static size_t incompleteUtf8Tail(const uint8_t *buffer, size_t size) {
  for (size_t k = 1; k <= 3 && k <= size; k++) {
    uint8_t c = buffer[size - k];
    if (c >= 0x80 && c <= 0xBF) {
      continue;  // continuation byte, look for the lead byte
    }
    size_t len = 0;
    if (c >= 0xC2 && c <= 0xDF) {
      len = 2;
    } else if (c >= 0xE0 && c <= 0xEF) {
      len = 3;
    } else if (c >= 0xF0 && c <= 0xF4) {
      len = 4;
    }
    // ASCII, invalid byte, or complete character: nothing to keep
    return (len > k) ? k : 0;
  }
  return 0;
}

void WebSocket_Server::flushTXbuffer(void) {
  if (_started) {
    if ((_TXbufferSize > 0) && (_websocket_server->connectedClients() > 0)) {
      if (_websocket_server) {
        if (_type == ESP3DClientType::websocket) {
          // data socket: text answers / machine output in TEXT frames, only V1
          // frames are BINARY. A character is never split across 2 frames.
          size_t tail = incompleteUtf8Tail(_TXbuffer, _TXbufferSize);
          size_t size = _TXbufferSize - tail;
          if (size > 0) {
            sanitizeUtf8(_TXbuffer, size);
            _websocket_server->broadcastTXT(_TXbuffer, size);
            esp3d_log_d("WS Broadcast txt port %d: %d bytes", port(),
                        (int)size);
          }
          // keep the incomplete character for the next frame
          memmove(_TXbuffer, _TXbuffer + size, tail);
          _TXbufferSize = tail;
          _lastTXflush = millis();
          return;
        } else {
          _websocket_server->broadcastBIN(_TXbuffer, _TXbufferSize);
          esp3d_log_d("WS Broadcast bin port %d: %d bytes", port(),
                      _TXbufferSize);
        }
      }
      // refresh timout
      _lastTXflush = millis();
    }
  }
  // reset buffer
  _TXbufferSize = 0;
}


void WebSocket_Server::handleV1Binary(uint8_t num, uint8_t *payload,
                                      size_t length) {
  (void)num;
  push2RXbuffer(payload, length);
}

