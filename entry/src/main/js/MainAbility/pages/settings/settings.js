import router from '@system.router';
import { getDefaultConfig, loadConfig, saveConfig } from '../../common/storage';
import { getRouteCount, getRouteName } from '../../common/demoData';

var POLL_OPTIONS = [1000, 1200, 1800, 2500];
var ZOOM_LABELS = ['Xa (0.7x)', 'Vừa (1.0x)', 'Gần (1.3x)'];

function trimUrl(url) {
  if (!url) {
    return '(chưa cấu hình)';
  }
  var clean = url;
  if (clean.indexOf('https://') === 0) {
    clean = clean.substring(8);
  }
  if (clean.length > 28) {
    return clean.substring(0, 26) + '..';
  }
  return clean;
}

export default {
  data: {
    modeLabel: 'Mô phỏng (Demo)',
    routeLabel: 'Trang Tien - Hoan Kiem',
    headingLabel: 'Xoay theo hướng đi',
    zoomLabel: 'Vừa (1.0x)',
    keepScreenLabel: 'Đang bật',
    vibrateLabel: 'Đang bật',
    pollLabel: '1.2 giây',
    debugLabel: 'Đang ẩn',
    apiUrlShort: '',
    roomIdText: ''
  },

  onInit: function () {
    var self = this;
    this.cfg = getDefaultConfig();
    this.syncLabels();
    loadConfig(function (loaded) {
      self.cfg = loaded;
      self.syncLabels();
    });
  },

  syncLabels: function () {
    this.modeLabel = this.cfg.mode === 'live' ? 'Live HTTPS API' : 'Mô phỏng (Demo)';
    this.routeLabel = getRouteName(this.cfg.routeIndex);
    this.headingLabel = this.cfg.headingUp ? 'Xoay theo hướng đi' : 'Cố định hướng Bắc';
    this.zoomLabel = ZOOM_LABELS[this.cfg.zoomLevel] || ZOOM_LABELS[1];
    this.keepScreenLabel = this.cfg.keepScreenOn ? 'Đang bật' : 'Đang tắt';
    this.vibrateLabel = this.cfg.vibrateAlert ? 'Đang bật' : 'Đang tắt';
    this.pollLabel = (Math.round(this.cfg.pollMs / 100) / 10) + ' giây';
    this.debugLabel = this.cfg.showDebug ? 'Đang hiện' : 'Đang ẩn';
    this.apiUrlShort = trimUrl(this.cfg.relayUrl);
    this.roomIdText = this.cfg.roomId || 'fit3-main';
  },

  persist: function () {
    saveConfig(this.cfg);
    this.syncLabels();
  },

  onToggleMode: function () {
    this.cfg.mode = this.cfg.mode === 'demo' ? 'live' : 'demo';
    this.persist();
  },

  onCycleRoute: function () {
    var total = getRouteCount();
    this.cfg.routeIndex = (this.cfg.routeIndex + 1) % total;
    this.persist();
  },

  onToggleHeading: function () {
    this.cfg.headingUp = !this.cfg.headingUp;
    this.persist();
  },

  onCycleZoom: function () {
    this.cfg.zoomLevel = (this.cfg.zoomLevel + 1) % 3;
    this.persist();
  },

  onToggleKeepScreen: function () {
    this.cfg.keepScreenOn = !this.cfg.keepScreenOn;
    this.persist();
  },

  onToggleVibrate: function () {
    this.cfg.vibrateAlert = !this.cfg.vibrateAlert;
    this.persist();
  },

  onCyclePoll: function () {
    var idx = 0;
    var i;
    for (i = 0; i < POLL_OPTIONS.length; i++) {
      if (POLL_OPTIONS[i] === this.cfg.pollMs) {
        idx = i;
        break;
      }
    }
    this.cfg.pollMs = POLL_OPTIONS[(idx + 1) % POLL_OPTIONS.length];
    this.persist();
  },

  onToggleDebug: function () {
    this.cfg.showDebug = !this.cfg.showDebug;
    this.persist();
  },

  onOpenProbe: function () {
    router.replace({
      uri: 'pages/probe/probe'
    });
  },

  onBackToMap: function () {
    var self = this;
    saveConfig(this.cfg, function () {
      router.replace({
        uri: 'pages/index/index',
        params: {
          mode: self.cfg.mode
        }
      });
    });
  }
};
