/*
  esp3d_message.cpp -  output functions class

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
#include "esp3d_message.h"

ESP3DMessageManager esp3d_message_manager;

bool ESP3DMessageManager::deleteMsg(ESP3DMessage* message) {
  if (!message) {
    esp3d_log_e("Message is null");
    return false;
  }
  if (message->data) {
    free(message->data);
  }
  free(message);
  return true;
}

ESP3DMessage* ESP3DMessageManager::newMsg(
    ESP3DClientType origin, ESP3DClientType target,
    ESP3DAuthenticationLevel authentication_level) {
  ESP3DMessage* newMsgPtr = (ESP3DMessage*)malloc(sizeof(ESP3DMessage));
  if (!newMsgPtr) {
    esp3d_log_e("Out of memory");
    return nullptr;
  }
  newMsgPtr->data = nullptr;
  newMsgPtr->size = 0;
  newMsgPtr->origin = origin;
  newMsgPtr->target = target;
  newMsgPtr->authentication_level = authentication_level;
  newMsgPtr->request_id.id = millis();
  newMsgPtr->type = ESP3DMessageType::head;
  return newMsgPtr;
}

ESP3DMessage* ESP3DMessageManager::newMsg(
    ESP3DClientType origin, ESP3DClientType target, const uint8_t* data,
    size_t length, ESP3DAuthenticationLevel authentication_level) {
  ESP3DMessage* newMsgPtr = newMsg(origin, target, authentication_level);
  if (newMsgPtr && !setDataContent(newMsgPtr, data, length)) {
    deleteMsg(newMsgPtr);
    return nullptr;
  }
  return newMsgPtr;
}

bool ESP3DMessageManager::setDataContent(ESP3DMessage* msg, const uint8_t* data,
                                         size_t length) {
  if (!msg) {
    esp3d_log_e("no valid msg container");
    return false;
  }
  if (!data || length == 0) {
    esp3d_log_e("no data to set");
    return false;
  }
  if (msg->data) {
    free(msg->data);
  }
  // one more byte for a '\0', so data can be read as a string
  msg->data = (uint8_t*)malloc(length + 1);
  if (!msg->data) {
    msg->size = 0;
    esp3d_log_e("Out of memory");
    return false;
  }
  memcpy(msg->data, data, length);
  msg->size = length;
  msg->data[length] = '\0';
  return true;
}
