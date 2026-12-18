import storage from '@system.storage';

// Compact key & value (< 24 bytes!) strictly under LiteOS @system.storage 128-byte value cap.
// Format: "<L|D>|<routeIdx>|<zoom>|<keepScr:1|0>|<vib:1|0>|<dbg:1|0>|<pollMs>"
var CONFIG_KEY = 'fit3_cfg3';

// In-memory cache shared across pages within the same app process (zero race condition)
var MEM_CFG = null;

export function getDefaultConfig() {
  return {
    mode: 'demo',
    routeIndex: 0,
    zoomLevel: 1,
    keepScreenOn: true,
    vibrateAlert: true,
    showDebug: false,
    relayUrl: 'https://fit3-map-relay.fit3-map-relay.workers.dev',
    roomId: 'fit3-main',
    relayToken: '',
    pollMs: 1200
  };
}

function cloneCfg(c) {
  return {
    mode: c.mode === 'live' ? 'live' : 'demo',
    routeIndex: c.routeIndex === 1 ? 1 : 0,
    zoomLevel: (c.zoomLevel === 0 || c.zoomLevel === 2) ? c.zoomLevel : 1,
    keepScreenOn: c.keepScreenOn ? true : false,
    vibrateAlert: c.vibrateAlert ? true : false,
    showDebug: c.showDebug ? true : false,
    relayUrl: c.relayUrl || 'https://fit3-map-relay.fit3-map-relay.workers.dev',
    roomId: c.roomId || 'fit3-main',
    relayToken: c.relayToken || '',
    pollMs: (typeof c.pollMs === 'number' && c.pollMs >= 800 && c.pollMs <= 5000) ? c.pollMs : 1200
  };
}

function encodeCompact(cfg) {
  var c = cloneCfg(cfg);
  return [
    c.mode === 'live' ? 'L' : 'D',
    c.routeIndex,
    c.zoomLevel,
    c.keepScreenOn ? 1 : 0,
    c.vibrateAlert ? 1 : 0,
    c.showDebug ? 1 : 0,
    c.pollMs
  ].join('|');
}

function decodeCompact(str) {
  var def = getDefaultConfig();
  if (!str || typeof str !== 'string') {
    return def;
  }
  var parts = str.split('|');
  if (parts.length < 7) {
    return def;
  }
  def.mode = parts[0] === 'L' ? 'live' : 'demo';
  def.routeIndex = parts[1] === '1' ? 1 : 0;
  var z = parseInt(parts[2], 10);
  if (z === 0 || z === 1 || z === 2) {
    def.zoomLevel = z;
  }
  def.keepScreenOn = parts[3] !== '0';
  def.vibrateAlert = parts[4] !== '0';
  def.showDebug = parts[5] === '1';
  var pm = parseInt(parts[6], 10);
  if (pm >= 800 && pm <= 5000) {
    def.pollMs = pm;
  }
  return def;
}

export function loadConfig(callback) {
  if (MEM_CFG !== null) {
    callback(cloneCfg(MEM_CFG));
    return;
  }
  try {
    storage.get({
      key: CONFIG_KEY,
      default: '',
      success: function (data) {
        var parsed = decodeCompact(data);
        MEM_CFG = cloneCfg(parsed);
        callback(cloneCfg(parsed));
      },
      fail: function () {
        var def = getDefaultConfig();
        MEM_CFG = cloneCfg(def);
        callback(def);
      }
    });
  } catch (e) {
    var def2 = getDefaultConfig();
    MEM_CFG = cloneCfg(def2);
    callback(def2);
  }
}

export function saveConfig(cfg, callback) {
  var clean = cloneCfg(cfg);
  MEM_CFG = cloneCfg(clean);
  var compactVal = encodeCompact(clean); // ~16 bytes, guaranteed < 128-byte LiteOS limit!
  try {
    storage.set({
      key: CONFIG_KEY,
      value: compactVal,
      success: function () {
        if (callback) {
          callback(true);
        }
      },
      fail: function () {
        if (callback) {
          callback(false);
        }
      }
    });
  } catch (e) {
    if (callback) {
      callback(false);
    }
  }
}
