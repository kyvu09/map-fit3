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
import { renderNavigationMap } from '../../common/mapRenderer';

function truncateText(str, maxLen) {
  if (!str) {
    return '';
  }
  if (str.length <= maxLen) {
    return str;
  }
  return str.substring(0, maxLen - 2) + '..';
}

export default {
  data: {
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
    isTurnRight: true,
    isTurnLeft: false,
    isTurnStraight: false,
    isTurnOther: false,
    otherArrowGlyph: '↑',
    showControls: false,
    playLabel: 'II',
    headingLabel: 'A',
    showDebugBar: false,
    debugText: 'DEMO'
  },

  onInit: function () {
    this.cfg = getDefaultConfig();
    this.demoState = createDemoState(0);
    this.currentFrame = buildDemoFrame(this.demoState);
    this.mapCtx = null;
    this.frameCount = 0;
    this.demoTickTimer = null;
    this.initDrawTimer = null;
    this.brightTimer = null;
    this.ctrlHideTimer = null;
    this.livePoller = null;
    this.lastAlertMs = 0;
    this.isActive = false;

    this.applyFrameToText(this.currentFrame);
  },

  onShow: function () {
    var self = this;
    this.isActive = true;
    loadConfig(function (loaded) {
      if (!self.isActive) {
        return;
      }
      self.cfg = loaded;
      self.headingLabel = self.cfg.headingUp ? 'A' : 'N';
      self.showDebugBar = self.cfg.showDebug || self.cfg.mode === 'live';

      if (!self.demoState || self.demoState.routeIndex !== self.cfg.routeIndex) {
        self.demoState = createDemoState(self.cfg.routeIndex);
      }

      self.startActiveMode();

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
    if (this.initDrawTimer !== null) {
      clearTimeout(this.initDrawTimer);
      this.initDrawTimer = null;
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

  getMapContext: function () {
    if (this.mapCtx) {
      return this.mapCtx;
    }
    try {
      var el = this.$refs.mapCanvas;
      if (el && el.getContext) {
        this.mapCtx = el.getContext('2d');
      }
    } catch (e) {
      this.mapCtx = null;
    }
    return this.mapCtx;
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
    // Sequential setTimeout prevents overlapping draw frames on LiteOS
    this.demoTickTimer = setTimeout(function () {
      self.demoTickTimer = null;
      if (!self.isActive || self.cfg.mode !== 'demo') {
        return;
      }
      if (!self.demoState.paused) {
        advanceDemoState(self.demoState, 1.0);
        self.currentFrame = buildDemoFrame(self.demoState);
        self.applyFrameToText(self.currentFrame);
        self.checkSpeedAlert(self.currentFrame);
        self.drawCurrentFrame();
      }
      self.scheduleNextDemoTick();
    }, 1000);
  },

  startActiveMode: function () {
    var self = this;
    this.stopAllTimers();

    if (this.cfg.mode === 'live') {
      this.playLabel = 'R';
      this.showDebugBar = true;
      this.debugText = 'LIVE: đang kết nối...';
      this.initDrawTimer = setTimeout(function () {
        self.initDrawTimer = null;
        if (self.isActive) {
          self.drawCurrentFrame();
        }
      }, 150);

      this.livePoller = createLivePoller({
        apiUrl: this.cfg.apiUrl,
        roomId: this.cfg.roomId,
        pollMs: this.cfg.pollMs,
        onFrame: function (frame) {
          if (!self.isActive) {
            return;
          }
          self.currentFrame = frame;
          self.applyFrameToText(frame);
          self.checkSpeedAlert(frame);
          self.drawCurrentFrame();
        },
        onStatus: function (msg, code, bytesLen) {
          if (!self.isActive) {
            return;
          }
          var extra = bytesLen > 0 ? (' ' + bytesLen + 'B') : '';
          self.debugText = msg + extra;
          self.showDebugBar = self.cfg.showDebug || code !== 200;
        }
      });
      this.livePoller.start();
      return;
    }

    // Demo navigation mode
    this.playLabel = this.demoState.paused ? '>' : 'II';
    this.currentFrame = buildDemoFrame(this.demoState);
    this.applyFrameToText(this.currentFrame);

    this.initDrawTimer = setTimeout(function () {
      self.initDrawTimer = null;
      if (!self.isActive) {
        return;
      }
      self.drawCurrentFrame();
      self.scheduleNextDemoTick();
    }, 150);
  },

  applyTurnArrowState: function (turnType) {
    var t = turnType || 'straight';
    this.isTurnRight = (t === 'right' || t === 'slight_right');
    this.isTurnLeft = (t === 'left' || t === 'slight_left');
    this.isTurnStraight = (t === 'straight');
    this.isTurnOther = (!this.isTurnRight && !this.isTurnLeft && !this.isTurnStraight);
    if (t === 'uturn') {
      this.otherArrowGlyph = '↺';
    } else if (t === 'roundabout') {
      this.otherArrowGlyph = '↻';
    } else if (t === 'arrive') {
      this.otherArrowGlyph = '◉';
    } else {
      this.otherArrowGlyph = '↑';
    }
  },

  applyFrameToText: function (frame) {
    if (!frame) {
      return;
    }
    this.etaText = frame.etaText || '-- phút · -- km';
    var spd = typeof frame.speedNow === 'number' ? frame.speedNow : 0;
    var lim = typeof frame.speedLimit === 'number' ? frame.speedLimit : 0;
    this.speedNowText = '' + spd;

    var hasLimit = lim > 0;
    var isOver = hasLimit && spd > lim;
    this.showSpeedLimit = hasLimit;
    this.showSpeedNormal = !isOver;
    this.showSpeedOver = isOver;
    this.speedLimitText = hasLimit ? ('' + lim) : '';

    var hasNext = typeof frame.nextSpeedLimit === 'number' && frame.nextSpeedLimit > 0;
    this.showNextLimit = hasNext;
    this.nextLimitText = hasNext ? ('' + frame.nextSpeedLimit) : '';
    this.nextLimitDistText = hasNext ? (frame.nextLimitDistText || '') : '';

    this.turnDistText = frame.turnDistText || '-- m';
    this.turnInstruction = truncateText(frame.turnInstruction || '', 30);
    this.applyTurnArrowState(frame.turnType);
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

  drawCurrentFrame: function () {
    if (!this.currentFrame) {
      return;
    }
    var ctx = this.getMapContext();
    if (!ctx) {
      return;
    }
    try {
      var mode = renderNavigationMap(ctx, this.currentFrame, {
        headingUp: this.cfg.headingUp,
        zoomLevel: this.cfg.zoomLevel
      });
      this.frameCount = this.frameCount + 1;
      if (this.cfg.mode === 'demo') {
        this.debugText = 'F' + this.frameCount + ' · ' + mode + ' · Z' + (this.cfg.zoomLevel + 1);
      }
    } catch (e) {
      this.showDebugBar = true;
      this.debugText = 'ERR: ' + String(e);
    }
  },

  revealControlsTemporarily: function () {
    var self = this;
    this.showControls = true;
    if (this.ctrlHideTimer !== null) {
      clearTimeout(this.ctrlHideTimer);
    }
    this.ctrlHideTimer = setTimeout(function () {
      self.ctrlHideTimer = null;
      self.showControls = false;
    }, 6000);
  },

  onTapMap: function () {
    if (this.showControls) {
      this.showControls = false;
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
      this.applyFrameToText(this.currentFrame);
      this.drawCurrentFrame();
    } else if (this.livePoller) {
      this.livePoller.triggerNow();
    }
  },

  onZoomIn: function () {
    if (this.cfg.zoomLevel < 2) {
      this.cfg.zoomLevel = this.cfg.zoomLevel + 1;
      saveConfig(this.cfg);
      this.drawCurrentFrame();
    }
    this.revealControlsTemporarily();
  },

  onZoomOut: function () {
    if (this.cfg.zoomLevel > 0) {
      this.cfg.zoomLevel = this.cfg.zoomLevel - 1;
      saveConfig(this.cfg);
      this.drawCurrentFrame();
    }
    this.revealControlsTemporarily();
  },

  onTogglePlay: function () {
    if (this.cfg.mode === 'demo') {
      this.demoState.paused = !this.demoState.paused;
      this.playLabel = this.demoState.paused ? '>' : 'II';
      this.currentFrame = buildDemoFrame(this.demoState);
      this.applyFrameToText(this.currentFrame);
      this.drawCurrentFrame();
    } else if (this.livePoller) {
      this.livePoller.triggerNow();
    }
    this.revealControlsTemporarily();
  },

  onToggleHeading: function () {
    this.cfg.headingUp = !this.cfg.headingUp;
    this.headingLabel = this.cfg.headingUp ? 'A' : 'N';
    saveConfig(this.cfg);
    this.drawCurrentFrame();
    this.revealControlsTemporarily();
  },

  onOpenSettings: function () {
    this.stopAllTimers();
    router.replace({
      uri: 'pages/settings/settings'
    });
  }
};
