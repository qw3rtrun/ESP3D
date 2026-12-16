/*
  esp3d_pins.h -  pins definition file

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

// Serial Pins
//-1 means use default pins of your board what ever the serial you choose
//    * UART 0 possible options are (1, 3), (2, 3) or (15, 13)
//    * UART 1 allows only TX on 2 if UART 0 is not (2, 3)
#ifndef ESP_RX_PIN
#define ESP_RX_PIN -1
#endif  // ESP_RX_PIN
#ifndef ESP_TX_PIN
#define ESP_TX_PIN -1
#endif  // ESP_TX_PIN


#ifndef ESP_LOG_RX_PIN
#define ESP_LOG_RX_PIN -1
#endif  // ESP_LOG_RX_PIN
#ifndef ESP_LOG_TX_PIN
#define ESP_LOG_TX_PIN -1
#endif  // ESP_LOG_TX_PIN

// I2C Pins
#ifndef ESP_SDA_PIN
#define ESP_SDA_PIN SDA
#endif  //~ESP_SDA_PIN

#ifndef ESP_SCL_PIN
#define ESP_SCL_PIN SCL
#endif  //~ESP_SCL_PIN

// Pins for the support of connected camera
#ifndef USE_BOARD_HEADER
#define USE_BOARD_HEADER 0
#endif  // USE_BOARD_HEADER


// Pins for the support of SD Card Reader
//-1 means use default pins of your board defined core
// this are overwrited if defined in configuration.h or myconfig.h

#ifndef ESP_SDIO_CLK_PIN
#define ESP_SDIO_CLK_PIN -1
#endif  // ESP_SDIO_CLK_PIN

#ifndef ESP_SDIO_CMD_PIN
#define ESP_SDIO_CMD_PIN -1
#endif  // ESP_SDIO_CMD_PIN

#ifndef ESP_SDIO_D0_PIN
#define ESP_SDIO_D0_PIN -1
#endif  // ESP_SDIO_D0_PIN

#ifndef ESP_SDIO_D1_PIN
#define ESP_SDIO_D1_PIN -1
#endif  // ESP_SDIO_D1_PIN

#ifndef ESP_SDIO_D2_PIN
#define ESP_SDIO_D2_PIN -1
#endif  // ESP_SDIO_D2_PIN

#ifndef ESP_SDIO_D3_PIN
#define ESP_SDIO_D3_PIN -1
#endif  // ESP_SDIO_D3_PIN

#ifndef ESP_SD_CS_PIN
#define ESP_SD_CS_PIN -1
#endif  // ESP_SD_CS_PIN
// These are hardcoded on ESP8266 to 12/13/14
// so modifications are ignored on ESP8266
#ifndef ESP_SD_MISO_PIN
#define ESP_SD_MISO_PIN -1
#endif  // ESP_SD_MISO_PIN
#ifndef ESP_SD_MOSI_PIN
#define ESP_SD_MOSI_PIN -1
#endif  // ESP_SD_MOSI_PIN
#ifndef ESP_SD_SCK_PIN
#define ESP_SD_SCK_PIN -1
#endif  // ESP_SD_SCK_PIN

#ifndef ESP_SD_DETECT_PIN
#define ESP_SD_DETECT_PIN -1
#endif  // ESP_SD_DETECT_PIN

//SPI pis for ethernet
#ifndef ETH_PHY_CS
#define ETH_PHY_CS   15
#endif // ETH_PHY_CS
#ifndef ETH_PHY_IRQ 
#define ETH_PHY_IRQ  4
#endif // ETH_PHY_IRQ
#ifndef ETH_PHY_RST
#define ETH_PHY_RST  5
#endif // ETH_PHY_RST
#ifndef ETH_SPI_SCK
#define ETH_SPI_SCK  14
#endif // ETH_SPI_SCK
#ifndef ETH_SPI_MISO
#define ETH_SPI_MISO 12
#endif // ETH_SPI_MISO
#ifndef ETH_SPI_MOSI
#define ETH_SPI_MOSI 13
#endif // ETH_SPI_MOSI



#ifdef SD_DEVICE_CONNECTION
#ifndef ESP_SD_DETECT_VALUE
#define ESP_SD_DETECT_VALUE LOW
#endif  // ESP_SD_DETECT_VALUE
#if SD_DEVICE_CONNECTION == ESP_SHARED_SD

#if SD_CARD_TYPE == ESP_FYSETC_WIFI_PRO_SDCARD
// #define all pins
// 1 - Undef all pins to be clear
#undef ESP_SD_CS_PIN
#undef ESP_SD_MISO_PIN
#undef ESP_SD_MOSI_PIN
#undef ESP_SD_SCK_PIN
#undef ESP_SD_DETECT_PIN
#undef ESP_FLAG_SHARED_SD_PIN
#undef ESP_FLAG_SHARED_SD_VALUE
#undef ESP_FLAG_SHARED_SD_IDLE_VALUE
// 2 - Define all pins / values for FYSETC_WIFI_PRO_SDCARD
#define ESP_SD_CS_PIN 13    // D3
#define ESP_SD_MISO_PIN 2   // D0
#define ESP_SD_MOSI_PIN 15  // CMD
#define ESP_SD_SCK_PIN 14   // CLK
#define ESP_SD_DETECT_PIN -1
#define ESP_FLAG_SHARED_SD_PIN 26
#define ESP_FLAG_SHARED_SD_VALUE LOW
#define ESP_FLAG_SHARED_SD_IDLE_VALUE HIGH
#define ESP_SD_CS_SENSE 32
#define ESP_SD_POWER_PIN 27
#define ESP_POWER_SD_VALUE LOW
#define ESP_SD_D1_PIN 4
#define ESP_SD_D2_PIN 12
#else
#ifndef ESP_FLAG_SHARED_SD_PIN
#define ESP_FLAG_SHARED_SD_PIN -1
#endif  // ESP_PIN_SHARED_SD
#endif  // SD_CARD_TYPE==ESP_FYSETC_WIFI_PRO_SDCARD

#ifndef ESP_FLAG_SHARED_SD_VALUE
#define ESP_FLAG_SHARED_SD_VALUE 0
#endif  // ESP_FLAG_SHARED_SD_VALUE
#ifndef ESP_FLAG_SHARED_SD_IDLE_VALUE
#define ESP_FLAG_SHARED_SD_IDLE_VALUE 1
#endif  // ESP_FLAG_SHARED_SD_IDLE_VALUE
#endif  // SD_DEVICE_CONNECTION == ESP_SHARED_SD
#endif  // SD_DEVICE_CONNECTION
