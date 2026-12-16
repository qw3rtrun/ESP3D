/*
  authentication_service.h -  authentication functions class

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

#ifndef _AUTHENTICATION_SERVICE_H
#define _AUTHENTICATION_SERVICE_H

const char DEFAULT_ADMIN_LOGIN[] = "admin";
const char DEFAULT_USER_LOGIN[] = "user";

#include "../../core/esp3d_message.h"
#include "../../include/esp3d_config.h"
#include "authentication_level_types.h"

#include <IPAddress.h>
struct auth_ip {
  IPAddress ip;
  ESP3DAuthenticationLevel level;
  ESP3DClientType client_type;
  char sessionID[17];
  uint32_t last_time;
  auth_ip *_next;
};
#include <ESP8266WebServer.h>
typedef ESP8266WebServer Authwebserver;
class AuthenticationService {
 public:
  static ESP3DAuthenticationLevel getAuthenticatedLevel(
      const char *pwd = nullptr, ESP3DMessage *esp3dmsg = nullptr);
  static bool begin();
  static void end();
  static void handle();
  static bool isadmin(const char *pwd);
  static void update();
  static bool isuser(const char *pwd);
  static bool attachWebServer(Authwebserver *webserver);
  static void detachWebServer();
  static uint32_t setSessionTimeout(uint32_t timeout);
  static uint32_t getSessionTimeout();
  static uint32_t getSessionRemaining(const char *sessionID);
  static bool isValidSession(const char *sessionID);
  static char *create_session_ID();
  static bool ClearCurrentHttpSession();
  static bool ClearAllSessions();
  static bool CreateSession(ESP3DAuthenticationLevel auth_level,
                            ESP3DClientType client_type,
                            const char *session_ID);
 private:
  static String _adminpwd;
  static String _userpwd;
  static bool AddAuthIP(auth_ip *item);
  static bool ClearAuthIP(IPAddress ip, const char *sessionID);
  static auth_ip *GetAuth(IPAddress ip, const char *sessionID);
  static ESP3DAuthenticationLevel ResetAuthIP(IPAddress ip,
                                              const char *sessionID);
  static Authwebserver *_webserver;
  static uint32_t _sessionTimeout;
  static auth_ip *_head;
  static uint8_t _current_nb_ip;
};

#endif  //_ESP3DSECURITY_H
