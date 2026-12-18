import router from '@system.router';
import brightness from '@system.brightness';
import vibrator from '@system.vibrator';

import { getDefaultConfig, loadConfig, saveConfig } from '../../common/storage';
import {
  createDemoState,
  advanceDemoState,
  jumpToNextManeuver,
  buildDemoFrame
} from '../../common/demoData';
import { createLivePoller } from '../../common/liveApi';

function truncateText(str, maxLen) {
  if (!str) {
    return '';
  }
  if (str.length <= maxLen) {
    return str;
  }
  return str.substring(0, maxLen - 2) + '..';
}

// Dirty-checked property setter (prevents redundant ACELite DOM watcher updates)
function setIfChanged(vm, key, value) {
  if (vm[key] !== value) {
    vm[key] = value;
  }
}

// Pixel-perfect 1:1 408x536 map vertical pan range: [-56px .. 0px]
// Zero image scaling on LiteOS CPU; only updates integer Y position in 4px steps.
function computeMapTop(panRatio) {
  var ratio = panRatio || 0;
  if (ratio < 0) {
    ratio = 0;
  }
  if (ratio > 1) {
    ratio = 1;
  }
  var rawTop = -56 + 56 * ratio;
  var topPx = Math.round(rawTop / 4) * 4;
  if (topPx < -56) {
    topPx = -56;
  }
  if (topPx > 0) {
    topPx = 0;
  }
  return topPx;
}

export default {
  data: {
    mapSrc: 'common/maps/map_right.png',
    mapTop: -56,
    arrowSrc: 'common/icons/turn_right.png',
    etaText: '7 phút · 3.4 km · 15:03',
    speedLimitText: '50',
    speedNowText: '47',
    nextLimitText: '40',
    nextLimitDistText: '250 m',
    showSpeedLimit: true,
    showSpeedNormal: true,
    showSpeedOver: false,
    showNextLimit: true,
    turnDistText: '150 m',
    turnInstruction: 'Rẽ phải vào Phố Tràng Tiền',
    showControls: false,
    playLabel: 'II',
    showDebugBar: false,
    debugText: 'UP 0s · OK'
  },

  onInit: function () {
    this.cfg = getDefaultConfig();
    this.demoState = createDemoState(0);
    this.currentFrame = buildDemoFrame(this.demoState);
    this.uptimeSec = 0;
    this.demoTickTimer = null;
    this.brightTimer = null;
    this.ctrlHideTimer = null;
    this.livePoller = null;
    this.lastAlertMs = 0;
    this.isActive = false;

    this.applyFrame(this.currentFrame);
  },

  onShow: function () {
    var self = this;
    this.isActive = true;
    loadConfig(function (loaded) {
      if (!self.isActive) {
        return;
      }
      self.cfg = loaded;
      if (self.mode === 'live' || self.mode === 'demo') {
        self.cfg.mode = self.mode;
      }
      setIfChanged(self, 'showDebugBar', self.cfg.showDebug || self.cfg.mode === 'live');

      if (!self.demoState || self.demoState.routeIndex !== self.cfg.routeIndex) {
        self.demoState = createDemoState(self.cfg.routeIndex);
      }

      self.startActiveMode();

      if (self.brightTimer !== null) {
        clearTimeout(self.brightTimer);
      }
      self.brightTimer = setTimeout(function () {
        self.brightTimer = null;
        if (self.isActive) {
          self.applyKeepScreenOn(self.cfg.keepScreenOn);
        }
      }, 300);
    });
  },

  onHide: function () {
    this.isActive = false;
    this.stopAllTimers();
    this.applyKeepScreenOn(false);
  },

  onDestroy: function () {
    this.isActive = false;
    this.stopAllTimers();
    this.applyKeepScreenOn(false);
  },

  applyKeepScreenOn: function (enable) {
    try {
      brightness.setKeepScreenOn({
        keepScreenOn: enable ? true : false,
        success: function () {},
        fail: function () {}
      });
    } catch (e) {
      // Safe fallback
    }
  },

  stopAllTimers: function () {
    if (this.demoTickTimer !== null) {
      clearTimeout(this.demoTickTimer);
      this.demoTickTimer = null;
    }
    if (this.brightTimer !== null) {
      clearTimeout(this.brightTimer);
      this.brightTimer = null;
    }
    if (this.ctrlHideTimer !== null) {
      clearTimeout(this.ctrlHideTimer);
      this.ctrlHideTimer = null;
    }
    if (this.livePoller !== null) {
      this.livePoller.stop();
      this.livePoller = null;
    }
  },

  scheduleNextDemoTick: function () {
    var self = this;
    if (this.demoTickTimer !== null) {
      clearTimeout(this.demoTickTimer);
      this.demoTickTimer = null;
    }
    if (!this.isActive || this.cfg.mode !== 'demo') {
      return;
    }
    this.demoTickTimer = setTimeout(function () {
      self.demoTickTimer = null;
      if (!self.isActive || self.cfg.mode !== 'demo') {
        return;
      }
      self.uptimeSec = self.uptimeSec + 1;
      if (!self.demoState.paused) {
        advanceDemoState(self.demoState, 1.0);
        self.currentFrame = buildDemoFrame(self.demoState);
        self.applyFrame(self.currentFrame);
        self.checkSpeedAlert(self.currentFrame);
      }
      if (self.cfg.showDebug) {
        setIfChanged(self, 'debugText', 'UP ' + self.uptimeSec + 's · IMG · Z' + (self.cfg.zoomLevel + 1));
      }
      self.scheduleNextDemoTick();
    }, 1000);
  },

  startActiveMode: function () {
    var self = this;
    this.stopAllTimers();

    if (this.cfg.mode === 'live') {
      setIfChanged(this, 'playLabel', 'R');
      setIfChanged(this, 'showDebugBar', true);
      setIfChanged(this, 'debugText', 'LIVE: đang kết nối...');

      this.livePoller = createLivePoller({
        relayUrl: this.cfg.relayUrl,
        roomId: this.cfg.roomId,
        relayToken: this.cfg.relayToken,
        pollMs: this.cfg.pollMs,
        onFrame: function (frame) {
          if (!self.isActive) {
            return;
          }
          self.currentFrame = frame;
          self.applyFrame(frame);
          self.checkSpeedAlert(frame);
        },
        onStatus: function (msg, code, bytesLen) {
          if (!self.isActive) {
            return;
          }
          var extra = bytesLen > 0 ? (' ' + bytesLen + 'B') : '';
          setIfChanged(self, 'debugText', msg + extra);
          setIfChanged(self, 'showDebugBar', self.cfg.showDebug || code !== 200);
        }
      });
      this.livePoller.start();
      return;
    }

    // Demo mode (zero canvas, native UIImage pan)
    setIfChanged(this, 'playLabel', this.demoState.paused ? '>' : 'II');
    this.currentFrame = buildDemoFrame(this.demoState);
    this.applyFrame(this.currentFrame);
    if (this.cfg.showDebug) {
      setIfChanged(this, 'debugText', 'UP ' + this.uptimeSec + 's · IMG · Z' + (this.cfg.zoomLevel + 1));
    }
    this.scheduleNextDemoTick();
  },

  applyFrame: function (frame) {
    if (!frame) {
      return;
    }
    setIfChanged(this, 'mapSrc', frame.mapSrc || 'common/maps/map_right.png');
    setIfChanged(this, 'mapTop', computeMapTop(frame.panRatio));
    setIfChanged(this, 'arrowSrc', frame.arrowSrc || 'common/icons/turn_right.png');
    setIfChanged(this, 'etaText', frame.etaText || '-- phút · -- km');

    var spd = typeof frame.speedNow === 'number' ? frame.speedNow : 0;
    var lim = typeof frame.speedLimit === 'number' ? frame.speedLimit : 0;
    setIfChanged(this, 'speedNowText', '' + spd);

    var hasLimit = lim > 0;
    var isOver = hasLimit && spd > lim;
    setIfChanged(this, 'showSpeedLimit', hasLimit);
    setIfChanged(this, 'showSpeedNormal', !isOver);
    setIfChanged(this, 'showSpeedOver', isOver);
    setIfChanged(this, 'speedLimitText', hasLimit ? ('' + lim) : '');

    var hasNext = typeof frame.nextSpeedLimit === 'number' && frame.nextSpeedLimit > 0;
    setIfChanged(this, 'showNextLimit', hasNext);
    setIfChanged(this, 'nextLimitText', hasNext ? ('' + frame.nextSpeedLimit) : '');
    setIfChanged(this, 'nextLimitDistText', hasNext ? (frame.nextLimitDistText || '') : '');

    setIfChanged(this, 'turnDistText', frame.turnDistText || '-- m');
    setIfChanged(this, 'turnInstruction', truncateText(frame.turnInstruction || '', 30));
  },

  checkSpeedAlert: function (frame) {
    if (!this.cfg || !this.cfg.vibrateAlert || !frame) {
      return;
    }
    if (frame.speedLimit > 0 && frame.speedNow > frame.speedLimit) {
      var now = (new Date()).getTime();
      if (now - this.lastAlertMs > 6000) {
        this.lastAlertMs = now;
        try {
          vibrator.vibrate({
            mode: 'short',
            success: function () {},
            fail: function () {}
          });
        } catch (e) {
          // Ignore
        }
      }
    }
  },

  revealControlsTemporarily: function () {
    var self = this;
    setIfChanged(this, 'showControls', true);
    if (this.ctrlHideTimer !== null) {
      clearTimeout(this.ctrlHideTimer);
    }
    this.ctrlHideTimer = setTimeout(function () {
      self.ctrlHideTimer = null;
      setIfChanged(self, 'showControls', false);
    }, 6000);
  },

  onTapMap: function () {
    if (this.showControls) {
      setIfChanged(this, 'showControls', false);
      if (this.ctrlHideTimer !== null) {
        clearTimeout(this.ctrlHideTimer);
        this.ctrlHideTimer = null;
      }
    } else {
      this.revealControlsTemporarily();
    }
  },

  onTapTurnCard: function () {
    if (this.cfg.mode === 'demo') {
      jumpToNextManeuver(this.demoState);
      this.currentFrame = buildDemoFrame(this.demoState);
      this.applyFrame(this.currentFrame);
    } else if (this.livePoller) {
      this.livePoller.triggerNow();
    }
  },

  onZoomIn: function () {
    if (this.cfg.zoomLevel < 2) {
      this.cfg.zoomLevel = this.cfg.zoomLevel + 1;
      saveConfig(this.cfg);
      this.applyFrame(this.currentFrame);
    }
    this.revealControlsTemporarily();
  },

  onZoomOut: function () {
    if (this.cfg.zoomLevel > 0) {
      this.cfg.zoomLevel = this.cfg.zoomLevel - 1;
      saveConfig(this.cfg);
      this.applyFrame(this.currentFrame);
    }
    this.revealControlsTemporarily();
  },

  onTogglePlay: function () {
    if (this.cfg.mode === 'demo') {
      this.demoState.paused = !this.demoState.paused;
      setIfChanged(this, 'playLabel', this.demoState.paused ? '>' : 'II');
      this.currentFrame = buildDemoFrame(this.demoState);
      this.applyFrame(this.currentFrame);
    } else if (this.livePoller) {
      this.livePoller.triggerNow();
    }
    this.revealControlsTemporarily();
  },

  onOpenSettings: function () {
    this.stopAllTimers();
    router.replace({
      uri: 'pages/settings/settings'
    });
  }
};
