/*
  esp3d_settings.cpp - settings functions class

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

#include "esp3d_settings.h"

#include <EEPROM.h>

#include "../include/esp3d_config.h"
#include "esp3d_string.h"

#ifndef STRINGIFY
#define STRINGIFY(x) #x
#endif  // STRINGIFY
#define STRING(x) STRINGIFY(x)

// EEPROM size: the settings use ESP_SETTINGS_END bytes
#define EEPROM_SIZE 512
static_assert(ESP_SETTINGS_END <= EEPROM_SIZE, "settings do not fit EEPROM");

// Current settings version (7 chars): any other value resets the settings
#define DEFAULT_SETTINGS_VERSION "ESP3DM1"

// Board variants can change the UART defaults with build flags
#ifndef DEFAULT_SERIAL_PINS
#define DEFAULT_SERIAL_PINS ESP_SERIAL_PINS_DEFAULT
#endif  // DEFAULT_SERIAL_PINS
#ifndef DEFAULT_BAUD_RATE
#define DEFAULT_BAUD_RATE 115200
#endif  // DEFAULT_BAUD_RATE

#if defined(STATION_WIFI_SSID) && defined(STATION_WIFI_PASSWORD)
#define DEFAULT_ESP_RADIO_MODE STRING(ESP_WIFI_STA)
#define DEFAULT_STA_SSID STATION_WIFI_SSID
#define DEFAULT_STA_PASSWORD STATION_WIFI_PASSWORD
#else
#define DEFAULT_ESP_RADIO_MODE STRING(ESP_AP_SETUP)
#define DEFAULT_STA_SSID "NETWORK_SSID"
#define DEFAULT_STA_PASSWORD "12345678"
#endif  // STATION_WIFI_SSID && STATION_WIFI_PASSWORD

using T = ESP3DSettingType;
static_assert(SERIAL_8N1 == 28, "default UART framing is not 8N1");

// Every setting: position, type, size (strings: max length), default.
// reset(true) resets the entries before ESP_SETTINGS_VERSION only, so the
// network settings come first.
static const ESP3DSettingDescription ESP3DSettingsData[] = {
    {ESP_RADIO_MODE, T::byte_t, 1, DEFAULT_ESP_RADIO_MODE},
    {ESP_STA_SSID, T::string_t, 32, DEFAULT_STA_SSID},
    {ESP_STA_PASSWORD, T::string_t, 64, DEFAULT_STA_PASSWORD},
    {ESP_BOOT_RADIO_STATE, T::byte_t, 1, "1"},
    {ESP_STA_FALLBACK_MODE, T::byte_t, 1, STRING(ESP_AP_SETUP)},
    {ESP_STA_FALLBACK_RETRY, T::byte_t, 1, "0"},
    {ESP_STA_IP_MODE, T::byte_t, 1, STRING(DHCP_MODE)},
    {ESP_STA_IP_VALUE, T::ip_t, 4, "192.168.0.254"},
    {ESP_STA_GATEWAY_VALUE, T::ip_t, 4, "192.168.0.254"},
    {ESP_STA_MASK_VALUE, T::ip_t, 4, "255.255.255.0"},
    {ESP_STA_DNS_VALUE, T::ip_t, 4, "192.168.0.254"},
    {ESP_AP_SSID, T::string_t, 32, "ESP3D"},
    {ESP_AP_PASSWORD, T::string_t, 64, "12345678"},
    {ESP_AP_IP_VALUE, T::ip_t, 4, "192.168.0.1"},
    {ESP_AP_CHANNEL, T::byte_t, 1, "11"},
    {ESP_SETTINGS_VERSION, T::string_t, 7, DEFAULT_SETTINGS_VERSION},
    {ESP_HOSTNAME, T::string_t, 32, "esp3d"},
    {ESP_HTTP_ON, T::byte_t, 1, "1"},
    {ESP_HTTP_PORT, T::integer_t, 4, "80"},
    {ESP_TELNET_ON, T::byte_t, 1, "1"},
    {ESP_TELNET_PORT, T::integer_t, 4, "23"},
    {ESP_WEBSOCKET_ON, T::byte_t, 1, "1"},
    {ESP_WEBSOCKET_PORT, T::integer_t, 4, "8282"},
    {ESP_BAUD_RATE, T::integer_t, 4, STRING(DEFAULT_BAUD_RATE)},
    {ESP_SERIAL_CONFIG, T::byte_t, 1, "28"},  // SERIAL_8N1
    {ESP_SERIAL_PINS, T::byte_t, 1, STRING(DEFAULT_SERIAL_PINS)},
    {ESP_ADMIN_PWD, T::string_t, 20, "admin"},
    {ESP_USER_PWD, T::string_t, 20, "user"},
    {ESP_SESSION_TIMEOUT, T::byte_t, 1, "3"},
    {ESP_SETUP, T::byte_t, 1, "0"},
};
static const size_t ESP3DSettingsDataSize =
    sizeof(ESP3DSettingsData) / sizeof(ESP3DSettingsData[0]);

const uint8_t SupportedApChannels[] = {1, 2, 3,  4,  5,  6,  7,
                                       8, 9, 10, 11, 12, 13, 14};
const uint8_t SupportedApChannelsSize =
    sizeof(SupportedApChannels) / sizeof(uint8_t);

const uint32_t SupportedBaudList[] = {
    300,    1200,   2400,   4800,   9600,   19200,  38400,   57600,   74880,
    115200, 230400, 250000, 460800, 500000, 921600, 1000000, 1500000, 2000000};
const size_t SupportedBaudListSize =
    sizeof(SupportedBaudList) / sizeof(uint32_t);

const ESP3DSerialFraming SupportedSerialFramings[] = {
    {"8N1", SERIAL_8N1}, {"8N2", SERIAL_8N2}, {"8E1", SERIAL_8E1},
    {"8E2", SERIAL_8E2}, {"8O1", SERIAL_8O1}, {"8O2", SERIAL_8O2},
    {"7N1", SERIAL_7N1}, {"7N2", SERIAL_7N2}, {"7E1", SERIAL_7E1},
    {"7E2", SERIAL_7E2}, {"7O1", SERIAL_7O1}, {"7O2", SERIAL_7O2},
};
const size_t SupportedSerialFramingsSize =
    sizeof(SupportedSerialFramings) / sizeof(SupportedSerialFramings[0]);
static_assert(sizeof(SupportedSerialFramings) /
                      sizeof(SupportedSerialFramings[0]) <=
                  SupportedSerialFramingsMax,
              "SupportedSerialFramingsMax too small");

bool ESP3DSettings::begin() { return GetSettingsVersion() != -1; }

const char* ESP3DSettings::serialFramingLabel(uint8_t config) {
  for (size_t i = 0; i < SupportedSerialFramingsSize; i++) {
    if (SupportedSerialFramings[i].config == config) {
      return SupportedSerialFramings[i].label;
    }
  }
  return nullptr;
}

const ESP3DSettingDescription* ESP3DSettings::getSettingPtr(
    const ESP3DSettingIndex index) {
  for (size_t i = 0; i < ESP3DSettingsDataSize; i++) {
    if (ESP3DSettingsData[i].index == index) {
      return &ESP3DSettingsData[i];
    }
  }
  esp3d_log_e("Invalid setting %d", index);
  return nullptr;
}

uint8_t ESP3DSettings::readByte(int pos, bool* haserror) {
  if (haserror) {
    *haserror = true;
  }
  uint8_t value = getDefaultByteSetting(pos);
  if (pos + 1 > EEPROM_SIZE) {
    esp3d_log_e("Error read byte %d", pos);
    return value;
  }
  EEPROM.begin(EEPROM_SIZE);
  value = EEPROM.read(pos);
  EEPROM.end();
  if (haserror) {
    *haserror = false;
  }
  return value;
}

bool ESP3DSettings::writeByte(int pos, const uint8_t value) {
  if (pos + 1 > EEPROM_SIZE) {
    esp3d_log_e("Error write byte %d", pos);
    return false;
  }
  EEPROM.begin(EEPROM_SIZE);
  EEPROM.write(pos, value);
  if (!EEPROM.commit()) {
    esp3d_log_e("Error commit %d", pos);
    return false;
  }
  EEPROM.end();
  return true;
}

// read a string: bytes up to the setting size or the first 0x00
// (multibyte characters like chinese are not supported)
const char* ESP3DSettings::readString(int pos, bool* haserror) {
  static char byte_buffer[65];
  const ESP3DSettingDescription* query = getSettingPtr(pos);
  byte_buffer[0] = 0;
  if (haserror) {
    *haserror = true;
  }
  if (!query || query->size >= sizeof(byte_buffer) ||
      pos + query->size + 1 > EEPROM_SIZE) {
    esp3d_log_e("Error read string %d", pos);
    return byte_buffer;
  }
  EEPROM.begin(EEPROM_SIZE);
  size_t i = 0;
  for (; i < query->size; i++) {
    char b = EEPROM.read(pos + i);
    if (b == 0 || !esp3d_string::isPrintableChar(b)) {
      break;
    }
    byte_buffer[i] = b;
  }
  byte_buffer[i] = 0;
  EEPROM.end();
  if (haserror) {
    *haserror = false;
  }
  return byte_buffer;
}

// write a string (bytes then 0x00)
bool ESP3DSettings::writeString(int pos, const char* byte_buffer) {
  const ESP3DSettingDescription* query = getSettingPtr(pos);
  if (!query || !byte_buffer) {
    esp3d_log_e("Error unknown entry %d", pos);
    return false;
  }
  size_t size_buffer = strlen(byte_buffer);
  if (size_buffer > query->size) {
    esp3d_log_e("Error string too long %d, %d", pos, size_buffer);
    return false;
  }
  if (pos + size_buffer + 1 > EEPROM_SIZE) {
    esp3d_log_e("Error write string %d", pos);
    return false;
  }
  EEPROM.begin(EEPROM_SIZE);
  for (size_t i = 0; i < size_buffer; i++) {
    EEPROM.write(pos + i, byte_buffer[i]);
  }
  EEPROM.write(pos + size_buffer, 0x00);
  if (!EEPROM.commit()) {
    esp3d_log_e("Error commit %d", pos);
    return false;
  }
  EEPROM.end();
  return true;
}

uint32_t ESP3DSettings::readUint32(int pos, bool* haserror) {
  if (haserror) {
    *haserror = true;
  }
  uint32_t res = getDefaultIntegerSetting(pos);
  if (pos + sizeof(uint32_t) > EEPROM_SIZE) {
    esp3d_log_e("Error read int %d", pos);
    return res;
  }
  EEPROM.begin(EEPROM_SIZE);
  for (uint8_t i = 0; i < sizeof(uint32_t); i++) {
    ((uint8_t*)(&res))[i] = EEPROM.read(pos + i);
  }
  EEPROM.end();
  if (haserror) {
    *haserror = false;
  }
  return res;
}

uint32_t ESP3DSettings::read_IP(int pos, bool* haserror) {
  return readUint32(pos, haserror);
}

String ESP3DSettings::readIPString(int pos, bool* haserror) {
  return _IpToString(readUint32(pos, haserror));
}

bool ESP3DSettings::writeUint32(int pos, const uint32_t value) {
  if (pos + sizeof(uint32_t) > EEPROM_SIZE) {
    esp3d_log_e("Error invalid entry %d", pos);
    return false;
  }
  EEPROM.begin(EEPROM_SIZE);
  for (uint8_t i = 0; i < sizeof(uint32_t); i++) {
    EEPROM.write(pos + i, ((uint8_t*)(&value))[i]);
  }
  if (!EEPROM.commit()) {
    esp3d_log_e("Error commit %d", pos);
    return false;
  }
  EEPROM.end();
  return true;
}

bool ESP3DSettings::writeIPString(int pos, const char* value) {
  return writeUint32(pos, _stringToIP(value));
}

// reset every setting to its default; networkonly: the network ones only
bool ESP3DSettings::reset(bool networkonly) {
  for (size_t j = 0; j < ESP3DSettingsDataSize; j++) {
    const ESP3DSettingDescription& setting = ESP3DSettingsData[j];
    if (networkonly && setting.index == ESP_SETTINGS_VERSION) {
      return true;
    }
    bool ok = true;
    switch (setting.type) {
      case T::string_t:
        ok = writeString(setting.index, setting.default_val);
        break;
      case T::byte_t:
        ok = writeByte(setting.index,
                       (uint8_t)strtoul(setting.default_val, NULL, 0));
        break;
      case T::integer_t:
      case T::ip_t:
        ok =
            writeUint32(setting.index, getDefaultIntegerSetting(setting.index));
        break;
      default:
        break;
    }
    if (!ok) {
      esp3d_log_e("Error reset %d to %s", setting.index, setting.default_val);
      return false;
    }
  }
  return true;
}

// Settings version: -1 if not the current one
int8_t ESP3DSettings::GetSettingsVersion() {
  String version = readString(ESP_SETTINGS_VERSION);
  if (!isValidStringSetting(version.c_str(), ESP_SETTINGS_VERSION)) {
    esp3d_log_e("Invalid Settings Version %s, should be %s", version.c_str(),
                DEFAULT_SETTINGS_VERSION);
    return -1;
  }
  return version.substring(5).toInt();
}

uint32_t ESP3DSettings::_stringToIP(const char* s) {
  IPAddress ipaddr;
  return ipaddr.fromString(s) ? (uint32_t)ipaddr : 0;
}

String ESP3DSettings::_IpToString(uint32_t ip_int) {
  IPAddress ipaddr(ip_int);
  return ipaddr.toString();
}

const char* ESP3DSettings::TargetBoard() { return "ESP82XX"; }

bool ESP3DSettings::isValidIPStringSetting(const char* value,
                                           ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* settingPtr = getSettingPtr(settingElement);
  if (!settingPtr || settingPtr->type != T::ip_t) {
    return false;
  }
  // exactly 4 parts of 1 to 3 digits, each up to 255
  uint parts = 0;
  uint digits = 0;
  uint partValue = 0;
  for (const char* p = value;; p++) {
    if (isDigit(*p)) {
      partValue = partValue * 10 + (*p - '0');
      if (++digits > 3 || partValue > 255) {
        return false;
      }
    } else if (*p == '.' || *p == 0) {
      if (digits == 0) {
        return false;
      }
      parts++;
      digits = 0;
      partValue = 0;
      if (*p == 0) {
        break;
      }
    } else {
      return false;
    }
  }
  return parts == 4;
}

bool ESP3DSettings::isValidStringSetting(const char* value,
                                         ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* settingPtr = getSettingPtr(settingElement);
  if (!settingPtr || settingPtr->type != T::string_t) {
    return false;
  }
  size_t len = strlen(value);
  if (len > settingPtr->size) {
    return false;
  }
  for (size_t i = 0; i < len; i++) {
    if (!esp3d_string::isPrintableChar(value[i])) {
      return false;
    }
  }
  switch (settingElement) {
    case ESP_SETTINGS_VERSION:
      return strcmp(value, DEFAULT_SETTINGS_VERSION) == 0;
    case ESP_HOSTNAME:
      // letters, digits and '-' only
      for (size_t i = 0; i < len; i++) {
        if (!(isdigit(value[i]) || isalpha(value[i]) || value[i] == '-')) {
          return false;
        }
      }
      return len >= 1;
    case ESP_STA_SSID:
    case ESP_AP_SSID:
      return len >= 1;
    case ESP_ADMIN_PWD:
    case ESP_USER_PWD:
      return len >= 1 && strchr(value, ' ') == nullptr;
    case ESP_STA_PASSWORD:
    case ESP_AP_PASSWORD:
      // no password or at least 8 chars
      return len == 0 || len >= 8;
    default:
      return false;
  }
}

bool ESP3DSettings::isValidIntegerSetting(uint32_t value,
                                          ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* settingPtr = getSettingPtr(settingElement);
  if (!settingPtr || settingPtr->type != T::integer_t) {
    return false;
  }
  switch (settingElement) {
    case ESP_BAUD_RATE:
      for (size_t i = 0; i < SupportedBaudListSize; i++) {
        if (value == SupportedBaudList[i]) {
          return true;
        }
      }
      return false;
    case ESP_HTTP_PORT:
    case ESP_TELNET_PORT:
    case ESP_WEBSOCKET_PORT:
      return value >= 1 && value <= 65535;
    default:
      return false;
  }
}

bool ESP3DSettings::isValidByteSetting(uint8_t value,
                                       ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* settingPtr = getSettingPtr(settingElement);
  if (!settingPtr || settingPtr->type != T::byte_t) {
    return false;
  }
  switch (settingElement) {
    case ESP_HTTP_ON:
    case ESP_TELNET_ON:
    case ESP_WEBSOCKET_ON:
    case ESP_SETUP:
    case ESP_BOOT_RADIO_STATE:
    case ESP_STA_FALLBACK_RETRY:
      return value == (uint8_t)ESP3DState::off ||
             value == (uint8_t)ESP3DState::on;
    case ESP_RADIO_MODE:
      return value == ESP_NO_NETWORK || value == ESP_WIFI_STA ||
             value == ESP_WIFI_AP || value == ESP_AP_SETUP;
    case ESP_STA_FALLBACK_MODE:
      return value == ESP_NO_NETWORK || value == ESP_AP_SETUP;
    case ESP_STA_IP_MODE:
      return value == DHCP_MODE || value == STATIC_IP_MODE;
    case ESP_AP_CHANNEL:
      return value >= 1 && value <= SupportedApChannelsSize;
    case ESP_SESSION_TIMEOUT:
      // minutes, 0 means no timeout
      return true;
    case ESP_SERIAL_CONFIG:
      return serialFramingLabel(value) != nullptr;
    case ESP_SERIAL_PINS:
      return value == ESP_SERIAL_PINS_DEFAULT ||
             value == ESP_SERIAL_PINS_SWAPPED || value == ESP_SERIAL_PINS_TX2;
    default:
      return false;
  }
}

uint32_t ESP3DSettings::getDefaultIntegerSetting(
    ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* query = getSettingPtr(settingElement);
  if (query) {
    if (query->type == T::ip_t) {
      return _stringToIP(query->default_val);
    }
    if (query->type == T::integer_t) {
      return (uint32_t)strtoul(query->default_val, NULL, 0);
    }
    esp3d_log_e("Error invalid type %d for %d", (uint)query->type,
                (uint)settingElement);
  }
  return 0;
}

const char* ESP3DSettings::getDefaultStringSetting(
    ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* query = getSettingPtr(settingElement);
  if (query && (query->type == T::string_t || query->type == T::ip_t)) {
    return query->default_val;
  }
  return NULL;
}

uint8_t ESP3DSettings::getDefaultByteSetting(ESP3DSettingIndex settingElement) {
  const ESP3DSettingDescription* query = getSettingPtr(settingElement);
  if (query && query->type == T::byte_t) {
    return (uint8_t)strtoul(query->default_val, NULL, 0);
  }
  return 0;
}
