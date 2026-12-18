import storage from '@system.storage';

var CONFIG_KEY = 'fit3_map_cfg_v2';

export function getDefaultConfig() {
  return {
    mode: 'demo',
    routeIndex: 0,
    zoomLevel: 1,
    keepScreenOn: true,
    vibrateAlert: true,
    showDebug: false,
    // Deployed Cloudflare Worker Relay URL (no trailing slash)
    relayUrl: 'https://fit3-map-relay.fit3-map-relay.workers.dev',
    roomId: 'fit3-main',
    relayToken: '',
    pollMs: 1400
  };
}

function mergeConfig(raw) {
  var def = getDefaultConfig();
  if (!raw || typeof raw !== 'object') {
    return def;
  }
  if (raw.mode === 'demo' || raw.mode === 'live') {
    def.mode = raw.mode;
  }
  if (typeof raw.routeIndex === 'number' && raw.routeIndex >= 0 && raw.routeIndex <= 1) {
    def.routeIndex = raw.routeIndex;
  }
  if (typeof raw.zoomLevel === 'number' && raw.zoomLevel >= 0 && raw.zoomLevel <= 2) {
    def.zoomLevel = raw.zoomLevel;
  }
  if (typeof raw.keepScreenOn === 'boolean') {
    def.keepScreenOn = raw.keepScreenOn;
  }
  if (typeof raw.vibrateAlert === 'boolean') {
    def.vibrateAlert = raw.vibrateAlert;
  }
  if (typeof raw.showDebug === 'boolean') {
    def.showDebug = raw.showDebug;
  }
  if (typeof raw.relayUrl === 'string' && raw.relayUrl.length > 0) {
    def.relayUrl = raw.relayUrl;
  }
  if (typeof raw.roomId === 'string' && raw.roomId.length > 0) {
    def.roomId = raw.roomId;
  }
  if (typeof raw.relayToken === 'string') {
    def.relayToken = raw.relayToken;
  }
  if (typeof raw.pollMs === 'number' && raw.pollMs >= 900 && raw.pollMs <= 5000) {
    def.pollMs = raw.pollMs;
  }
  return def;
}

export function loadConfig(callback) {
  try {
    storage.get({
      key: CONFIG_KEY,
      default: '',
      success: function (data) {
        if (!data) {
          callback(getDefaultConfig());
          return;
        }
        try {
          var parsed = JSON.parse(data);
          callback(mergeConfig(parsed));
        } catch (e) {
          callback(getDefaultConfig());
        }
      },
      fail: function () {
        callback(getDefaultConfig());
      }
    });
  } catch (e) {
    callback(getDefaultConfig());
  }
}

export function saveConfig(cfg, callback) {
  var clean = mergeConfig(cfg);
  try {
    storage.set({
      key: CONFIG_KEY,
      value: JSON.stringify(clean),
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
