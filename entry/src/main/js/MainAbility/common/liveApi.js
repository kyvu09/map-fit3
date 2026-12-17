import fetch from '@system.fetch';

// Live HTTPS Navigation Client for Huawei Watch Fit 3
// Strictly enforces Fit 3 rules:
// 1. HTTPS only
// 2. Single socket at a time (no concurrent fetch -> prevents error -9)
// 3. Never relies on complete() callback (schedules next poll in success()/fail())
// 4. Compact JSON payload (< 3 KB) projected to local meters or screen coords
// 5. ES5 only, zero RegExp

function isHttpsUrl(url) {
  if (!url || typeof url !== 'string') {
    return false;
  }
  return url.indexOf('https://') === 0;
}

function buildRequestUrl(baseUrl, roomId, seq) {
  var sep = baseUrl.indexOf('?') >= 0 ? '&' : '?';
  return baseUrl + sep + 'room=' + encodeURIComponent(roomId) + '&seq=' + seq;
}

// Expected compact JSON format from Cloudflare Worker / Companion Server (< 2.5 KB):
// {
//   "eta": "7 phút · 3.4 km · 15:03",
//   "spd": 47,
//   "lim": 50,
//   "nlim": 40,
//   "ndist": "250 m",
//   "turn": "right",               // straight|left|right|slight_left|slight_right|uturn|roundabout|arrive
//   "tdist": "150 m",
//   "instr": "Rẽ phải vào Phố Tràng Tiền",
//   "hdg": 0,                      // heading degrees (0=North, 90=East)
//   "x": 0, "y": 0,                // current position in local meters
//   "pr": [[0,-40],[0,0]],         // passed route polyline [[x,y],...]
//   "ar": [[0,0],[0,150],[180,150]], // active route polyline [[x,y],...]
//   "rd": [                        // nearby roads: [tier, [[x,y],...]]
//     [2, [[0,-200],[0,300]]],
//     [1, [[-120,260],[240,180]]]
//   ],
//   "lb": [                        // optional street labels: ["Trang Tien", x, y]
//     ["Dong Khoi", -100, -15]
//   ]
// }
function parseLivePayload(rawText) {
  var obj = JSON.parse(rawText);
  if (!obj || typeof obj !== 'object') {
    return null;
  }
  var roads = [];
  var i;
  if (obj.rd && obj.rd.length) {
    for (i = 0; i < obj.rd.length; i++) {
      var r = obj.rd[i];
      if (r && r.length >= 2) {
        roads.push({
          tier: r[0],
          pts: r[1]
        });
      }
    }
  }
  var labels = [];
  if (obj.lb && obj.lb.length) {
    for (i = 0; i < obj.lb.length; i++) {
      var lb = obj.lb[i];
      if (lb && lb.length >= 3) {
        labels.push({
          text: '' + lb[0],
          x: lb[1],
          y: lb[2]
        });
      }
    }
  }

  return {
    source: 'live',
    etaText: obj.eta ? '' + obj.eta : '-- phút · -- km',
    speedNow: typeof obj.spd === 'number' ? Math.round(obj.spd) : 0,
    speedLimit: typeof obj.lim === 'number' ? Math.round(obj.lim) : 0,
    nextSpeedLimit: typeof obj.nlim === 'number' ? Math.round(obj.nlim) : 0,
    nextLimitDistText: obj.ndist ? '' + obj.ndist : '',
    turnType: obj.turn ? '' + obj.turn : 'straight',
    turnDistText: obj.tdist ? '' + obj.tdist : '-- m',
    turnInstruction: obj.instr ? '' + obj.instr : 'Đang chờ chỉ dẫn...',
    posX: typeof obj.x === 'number' ? obj.x : 0,
    posY: typeof obj.y === 'number' ? obj.y : 0,
    headingDeg: typeof obj.hdg === 'number' ? obj.hdg : 0,
    areas: [],
    roads: roads,
    labels: labels,
    passedRoute: obj.pr && obj.pr.length ? obj.pr : [],
    activeRoute: obj.ar && obj.ar.length ? obj.ar : []
  };
}

export function createLivePoller(options) {
  var active = false;
  var inFlight = false;
  var timerId = null;
  var seq = 0;

  var cfg = {
    apiUrl: options.apiUrl || '',
    roomId: options.roomId || 'fit3-demo',
    pollMs: options.pollMs || 1200,
    onFrame: options.onFrame,
    onStatus: options.onStatus
  };

  function clearScheduled() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  }

  function scheduleNext(delayMs) {
    clearScheduled();
    if (!active) {
      return;
    }
    var safeDelay = delayMs;
    if (safeDelay < 700) {
      safeDelay = 700;
    }
    timerId = setTimeout(function () {
      timerId = null;
      doPoll();
    }, safeDelay);
  }

  function doPoll() {
    if (!active || inFlight) {
      return;
    }
    if (!isHttpsUrl(cfg.apiUrl)) {
      if (cfg.onStatus) {
        cfg.onStatus('ERR: URL phải là https://', 0, 0);
      }
      return;
    }

    inFlight = true;
    seq = seq + 1;
    var reqUrl = buildRequestUrl(cfg.apiUrl, cfg.roomId, seq);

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
              if (cfg.onFrame) {
                cfg.onFrame(frame);
              }
              if (cfg.onStatus) {
                cfg.onStatus('LIVE OK #' + seq, 200, bytesLen);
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
          // Backoff slightly on network error (min 1500ms)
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
