import fetch from '@system.fetch';
import file from '@system.file';
import { getArrowIconForTurn, getDefaultMapForTurn } from './demoData';
import { decodeF3M1Base64ToBinFile, writeRawBase64File } from './rleDecoder';

// Live HTTPS Navigation Client for Huawei Watch Fit 3 (LiteOS)
// Strictly enforces Fit 3 rules:
// 1. HTTPS only + responseType: 'text' (JSON & Base64)
// 2. Single socket at a time (sequential polling -> never hits error -9)
// 3. Never uses complete() callback (schedules next step directly in success()/fail())
// 4. Streams F3M1 RLE Base64 -> LiteOS native .png.bin (or raw .png) into rotating 2-file storage
// 5. Pure ES5, zero RegExp

function isHttpsUrl(url) {
  if (!url || typeof url !== 'string') {
    return false;
  }
  return url.indexOf('https://') === 0;
}

function stripTrailingSlash(url) {
  var u = url || '';
  while (u.length > 0 && u.charAt(u.length - 1) === '/') {
    u = u.substring(0, u.length - 1);
  }
  return u;
}

function buildNavUrl(baseUrl, roomId, token, seq, lastImgId) {
  var u = stripTrailingSlash(baseUrl) + '/nav?room=' + encodeURIComponent(roomId) + '&seq=' + seq;
  if (lastImgId && lastImgId.length > 0) {
    u = u + '&lastImg=' + encodeURIComponent(lastImgId);
  }
  if (token && token.length > 0) {
    u = u + '&key=' + encodeURIComponent(token);
  }
  return u;
}

function buildMapUrl(baseUrl, roomId, token, imgId) {
  var u = stripTrailingSlash(baseUrl) + '/map?room=' + encodeURIComponent(roomId) + '&id=' + encodeURIComponent(imgId);
  if (token && token.length > 0) {
    u = u + '&key=' + encodeURIComponent(token);
  }
  return u;
}

function parseLivePayload(rawText) {
  var obj = JSON.parse(rawText);
  if (!obj || typeof obj !== 'object') {
    return null;
  }
  var turnType = obj.turn ? '' + obj.turn : 'straight';
  var pan = typeof obj.pan === 'number' ? obj.pan : 0;
  if (pan < 0) {
    pan = 0;
  }
  if (pan > 1) {
    pan = 1;
  }
  return {
    source: 'live',
    etaText: obj.eta ? '' + obj.eta : '-- phút · -- km',
    speedNow: typeof obj.spd === 'number' ? Math.round(obj.spd) : 0,
    speedLimit: typeof obj.lim === 'number' ? Math.round(obj.lim) : 0,
    nextSpeedLimit: typeof obj.nlim === 'number' ? Math.round(obj.nlim) : 0,
    nextLimitDistText: obj.ndist ? '' + obj.ndist : '',
    turnType: turnType,
    arrowSrc: getArrowIconForTurn(turnType),
    turnDistText: obj.tdist ? '' + obj.tdist : '-- m',
    turnInstruction: obj.instr ? '' + obj.instr : 'Đang chờ chỉ dẫn...',
    mapSrc: getDefaultMapForTurn(turnType),
    panRatio: pan,
    imgId: obj.imgId ? '' + obj.imgId : '',
    imgFmt: obj.imgFmt ? '' + obj.imgFmt : 'png',
    imgB64: obj.imgB64 ? '' + obj.imgB64 : '',
    ageMs: typeof obj.ageMs === 'number' ? obj.ageMs : 0
  };
}

export function createLivePoller(options) {
  var active = false;
  var inFlight = false;
  var timerId = null;
  var seq = 0;
  var mapSlot = 0;
  var lastImgId = '';
  var activeImgUri = '';
  var savedFiles = [];

  var cfg = {
    relayUrl: options.relayUrl || '',
    roomId: options.roomId || 'fit3-main',
    relayToken: options.relayToken || '',
    pollMs: options.pollMs || 1400,
    onFrame: options.onFrame,
    onStatus: options.onStatus
  };

  function clearScheduled() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  }

  function deleteOldFile(uri) {
    try {
      file.delete({
        uri: uri,
        success: function () {},
        fail: function () {}
      });
    } catch (e) {
      // Ignore safely
    }
  }

  function scheduleNext(delayMs) {
    clearScheduled();
    if (!active) {
      return;
    }
    var safeDelay = delayMs;
    if (safeDelay < 750) {
      safeDelay = 750;
    }
    timerId = setTimeout(function () {
      timerId = null;
      doPoll();
    }, safeDelay);
  }

  function downloadLiveMap(frame) {
    if (!active || !isHttpsUrl(cfg.relayUrl) || !frame.imgId) {
      scheduleNext(cfg.pollMs);
      return;
    }
    // Wait 700ms after /nav before opening next socket on Fit 3
    clearScheduled();
    timerId = setTimeout(function () {
      timerId = null;
      if (!active || inFlight) {
        return;
      }
      inFlight = true;
      var mapUrl = buildMapUrl(cfg.relayUrl, cfg.roomId, cfg.relayToken, frame.imgId);
      try {
        fetch.fetch({
          url: mapUrl,
          method: 'GET',
          responseType: 'text',
          success: function (res) {
            inFlight = false;
            if (!active) {
              return;
            }
            var b64 = (res && typeof res.data === 'string') ? res.data : '';
            if (b64.length < 24) {
              scheduleNext(cfg.pollMs);
              return;
            }
            mapSlot = mapSlot + 1;
            var isPng = frame.imgFmt === 'png';
            var targetUri = 'internal://app/lm_' + mapSlot + (isPng ? '.png' : '.png.bin');

            var onDecoded = function (uri) {
              if (!active) {
                deleteOldFile(uri);
                return;
              }
              lastImgId = frame.imgId;
              activeImgUri = uri;
              savedFiles.push(uri);
              while (savedFiles.length > 2) {
                deleteOldFile(savedFiles.shift());
              }
              frame.mapSrc = activeImgUri;
              if (cfg.onFrame) {
                cfg.onFrame(frame);
              }
              if (cfg.onStatus) {
                cfg.onStatus('MAP OK ' + frame.imgId, 200, b64.length);
              }
              scheduleNext(cfg.pollMs);
            };

            var onDecodeErr = function (errTag) {
              deleteOldFile(targetUri);
              if (cfg.onStatus) {
                cfg.onStatus('MAP ERR ' + errTag, 200, b64.length);
              }
              scheduleNext(cfg.pollMs);
            };

            if (isPng) {
              writeRawBase64File(b64, targetUri, onDecoded, onDecodeErr);
            } else {
              decodeF3M1Base64ToBinFile(b64, targetUri, onDecoded, onDecodeErr);
            }
          },
          fail: function (data, code) {
            inFlight = false;
            if (cfg.onStatus) {
              cfg.onStatus('MAP NET ' + code, code, 0);
            }
            scheduleNext(1500);
          }
        });
      } catch (ex) {
        inFlight = false;
        scheduleNext(1500);
      }
    }, 700);
  }

  function doPoll() {
    if (!active || inFlight) {
      return;
    }
    if (!isHttpsUrl(cfg.relayUrl)) {
      if (cfg.onStatus) {
        cfg.onStatus('ERR: URL phải là https://', 0, 0);
      }
      return;
    }

    inFlight = true;
    seq = seq + 1;
    var reqUrl = buildNavUrl(cfg.relayUrl, cfg.roomId, cfg.relayToken, seq, lastImgId);

    try {
      fetch.fetch({
        url: reqUrl,
        method: 'GET',
        responseType: 'text',
        success: function (res) {
          inFlight = false;
          if (!active) {
            return;
          }
          var text = '';
          if (res && typeof res.data === 'string') {
            text = res.data;
          } else if (res && res.data) {
            try {
              text = JSON.stringify(res.data);
            } catch (e) {
              text = '';
            }
          }
          var bytesLen = text.length;
          try {
            var frame = parseLivePayload(text);
            if (frame) {
              if (activeImgUri && frame.imgId && frame.imgId === lastImgId) {
                frame.mapSrc = activeImgUri;
              }
              if (frame.imgId && frame.imgB64 && frame.imgB64.length > 24 && frame.imgId !== lastImgId) {
                // Fast path: inline PNG delivered in the same /nav response (saves 5s fetch!)
                mapSlot = mapSlot + 1;
                var inlineUri = 'internal://app/lm_' + mapSlot + '.png';
                writeRawBase64File(
                  frame.imgB64,
                  inlineUri,
                  function (uri) {
                    if (!active) {
                      deleteOldFile(uri);
                      return;
                    }
                    lastImgId = frame.imgId;
                    activeImgUri = uri;
                    savedFiles.push(uri);
                    while (savedFiles.length > 2) {
                      deleteOldFile(savedFiles.shift());
                    }
                    frame.mapSrc = activeImgUri;
                    if (cfg.onFrame) {
                      cfg.onFrame(frame);
                    }
                    if (cfg.onStatus) {
                      cfg.onStatus('LIVE+PNG #' + seq, 200, bytesLen);
                    }
                    scheduleNext(cfg.pollMs);
                  },
                  function () {
                    deleteOldFile(inlineUri);
                    scheduleNext(cfg.pollMs);
                  }
                );
                return;
              }
              if (cfg.onFrame) {
                cfg.onFrame(frame);
              }
              if (cfg.onStatus) {
                cfg.onStatus('LIVE OK #' + seq, 200, bytesLen);
              }
              if (frame.imgId && frame.imgId !== lastImgId && frame.imgFmt === 'png') {
                downloadLiveMap(frame);
                return;
              }
            } else if (cfg.onStatus) {
              cfg.onStatus('JSON rỗng', 200, bytesLen);
            }
          } catch (parseErr) {
            if (cfg.onStatus) {
              cfg.onStatus('Parse lỗi: ' + String(parseErr), 200, bytesLen);
            }
          }
          scheduleNext(cfg.pollMs);
        },
        fail: function (data, code) {
          inFlight = false;
          if (!active) {
            return;
          }
          var errCode = typeof code !== 'undefined' ? code : -1;
          if (cfg.onStatus) {
            cfg.onStatus('Mạng lỗi ' + errCode, errCode, 0);
          }
          scheduleNext(1500);
        }
      });
    } catch (ex) {
      inFlight = false;
      if (cfg.onStatus) {
        cfg.onStatus('Fetch ex: ' + String(ex), -1, 0);
      }
      scheduleNext(1800);
    }
  }

  return {
    start: function () {
      if (active) {
        return;
      }
      active = true;
      if (cfg.onStatus) {
        cfg.onStatus('Đang kết nối HTTPS...', 0, 0);
      }
      doPoll();
    },
    stop: function () {
      active = false;
      inFlight = false;
      clearScheduled();
      while (savedFiles.length > 0) {
        deleteOldFile(savedFiles.shift());
      }
      activeImgUri = '';
      lastImgId = '';
    },
    triggerNow: function () {
      if (!active || inFlight) {
        return;
      }
      clearScheduled();
      doPoll();
    }
  };
}
