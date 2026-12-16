/*
 upload-updatefw.cpp - ESP3D http handle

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
#include <ESP8266WebServer.h>

#include "../../../include/esp3d_config.h"
#include "../../authentication/authentication_service.h"
#include "../http_server.h"

// Firmware upload (/updatefw, admin only). The image (.bin, or .bin.gz that
// the bootloader unpacks) is written to the free sketch space; /updatefw
// then reports the status and restarts on success.
void HTTP_Server::WebUpdateUpload() {
  static uint32_t downloadsize = 0;
  if (AuthenticationService::getAuthenticatedLevel() !=
      ESP3DAuthenticationLevel::admin) {
    _upload_status = UPLOAD_STATUS_FAILED;
    esp3d_log_e("Update rejected: not admin");
  } else {
    HTTPUpload& upload = _webserver->upload();
    if (upload.status == UPLOAD_FILE_START) {
      _upload_status = UPLOAD_STATUS_ONGOING;
      // the page sends the file size as <filename>S
      String sizeargname = upload.filename + "S";
      downloadsize = _webserver->hasArg(sizeargname.c_str())
                         ? _webserver->arg(sizeargname).toInt()
                         : 0;
      if (downloadsize > ESP3DHal::maxUpdateSize() ||
          !Update.begin(ESP3DHal::maxUpdateSize())) {
        _upload_status = UPLOAD_STATUS_FAILED;
        esp3d_log_e("Update rejected: not enough space");
      }
    } else if (_upload_status != UPLOAD_STATUS_ONGOING) {
      // failed earlier: ignore the rest
    } else if (upload.status == UPLOAD_FILE_WRITE) {
      if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) {
        _upload_status = UPLOAD_STATUS_FAILED;
        esp3d_log_e("Update write failed");
      }
    } else if (upload.status == UPLOAD_FILE_END) {
      if ((downloadsize == 0 || downloadsize == upload.totalSize) &&
          Update.end(true)) {
        _upload_status = UPLOAD_STATUS_SUCCESSFUL;
      } else {
        _upload_status = UPLOAD_STATUS_FAILED;
        esp3d_log_e("Update failed");
      }
    } else {
      _upload_status = UPLOAD_STATUS_FAILED;
    }
  }
  if (_upload_status == UPLOAD_STATUS_FAILED) {
    cancelUpload();
    Update.end();
  }
}
