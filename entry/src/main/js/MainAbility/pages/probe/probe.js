import router from '@system.router';
import fetch from '@system.fetch';
import file from '@system.file';
import { getDefaultConfig, loadConfig } from '../../common/storage';
import { decodeF3M1Base64ToBinFile, writeRawBase64File } from '../../common/rleDecoder';

function stripSlash(u) {
  var s = u || '';
  while (s.length > 0 && s.charAt(s.length - 1) === '/') {
    s = s.substring(0, s.length - 1);
  }
  return s;
}

export default {
  data: {
    hasProbeImg: false,
    probeImgSrc: '',
    showOverlay: true,
    hideOverlay: false,
    line1: 'Sẵn sàng kiểm thử Worker',
    line2: 'Chạm từng nút bên dưới',
    line3: ''
  },

  onInit: function () {
    var self = this;
    this.cfg = getDefaultConfig();
    this.busy = false;
    this.sizeTimer = null;
    this.probeSeq = 0;
    this.lastUri = '';
    loadConfig(function (loaded) {
      self.cfg = loaded;
      var host = loaded.relayUrl || '';
      if (host.indexOf('https://') === 0) {
        host = host.substring(8);
      }
      if (host.length > 26) {
        host = host.substring(0, 24) + '..';
      }
      self.line3 = host;
    });
  },

  onDestroy: function () {
    if (this.sizeTimer !== null) {
      clearTimeout(this.sizeTimer);
      this.sizeTimer = null;
    }
    if (this.lastUri) {
      this.deleteFileSafe(this.lastUri);
    }
  },

  deleteFileSafe: function (uri) {
    try {
      file.delete({
        uri: uri,
        success: function () {},
        fail: function () {}
      });
    } catch (e) {
      // Ignore
    }
  },

  getBaseUrl: function () {
    return stripSlash(this.cfg ? this.cfg.relayUrl : '');
  },

  onToggleOverlay: function () {
    this.showOverlay = !this.showOverlay;
    this.hideOverlay = !this.showOverlay;
  },

  onBack: function () {
    router.replace({
      uri: 'pages/settings/settings'
    });
  },

  onTestHealth: function () {
    var self = this;
    if (this.busy) {
      return;
    }
    var base = this.getBaseUrl();
    if (base.indexOf('https://') !== 0) {
      this.line1 = 'URL chưa hợp lệ (https://)';
      return;
    }
    this.busy = true;
    this.line1 = 'Đang gọi /health...';
    this.line2 = '';
    var t0 = (new Date()).getTime();
    fetch.fetch({
      url: base + '/health',
      method: 'GET',
      responseType: 'text',
      success: function (res) {
        self.busy = false;
        var ms = (new Date()).getTime() - t0;
        var len = res && res.data ? ('' + res.data).length : 0;
        self.line1 = 'HEALTH OK (' + ms + 'ms)';
        self.line2 = 'HTTP ' + (res ? res.code : 200) + ' · ' + len + ' B';
      },
      fail: function (data, code) {
        self.busy = false;
        var ms = (new Date()).getTime() - t0;
        self.line1 = 'HEALTH FAIL code=' + code;
        self.line2 = 'Sau ' + ms + 'ms';
      }
    });
  },

  onTestRle: function () {
    var self = this;
    if (this.busy) {
      return;
    }
    var base = this.getBaseUrl();
    this.busy = true;
    this.line1 = 'Đang tải /test/rle...';
    this.line2 = 'Chờ giải mã → .png.bin';
    var t0 = (new Date()).getTime();

    fetch.fetch({
      url: base + '/test/rle?scale=2',
      method: 'GET',
      responseType: 'text',
      success: function (res) {
        var fetchMs = (new Date()).getTime() - t0;
        var b64 = (res && typeof res.data === 'string') ? res.data : '';
        self.line1 = 'Tải RLE ' + b64.length + 'B (' + fetchMs + 'ms)';
        self.line2 = 'Đang giải mã 408x480...';
        self.probeSeq = self.probeSeq + 1;
        var nextUri = 'internal://app/pr_rle_' + self.probeSeq + '.png.bin';

        decodeF3M1Base64ToBinFile(
          b64,
          nextUri,
          function (uri, w, h, totalBytes) {
            self.busy = false;
            var totalMs = (new Date()).getTime() - t0;
            var old = self.lastUri;
            self.lastUri = uri;
            self.probeImgSrc = uri;
            self.hasProbeImg = true;
            self.showOverlay = false;
            self.hideOverlay = true;
            self.line1 = 'RLE OK ' + w + 'x' + h;
            self.line2 = totalBytes + 'B · ' + totalMs + 'ms';
            if (old && old !== uri) {
              self.deleteFileSafe(old);
            }
          },
          function (errTag, written) {
            self.busy = false;
            self.line1 = 'RLE ERR: ' + errTag;
            self.line2 = 'Written ' + written + 'B';
          }
        );
      },
      fail: function (data, code) {
        self.busy = false;
        self.line1 = 'RLE FETCH FAIL=' + code;
        self.line2 = 'Kiểm tra mạng & URL';
      }
    });
  },

  onTestPng: function () {
    var self = this;
    if (this.busy) {
      return;
    }
    var base = this.getBaseUrl();
    this.busy = true;
    this.line1 = 'Đang tải /test/png...';
    this.line2 = 'Kiểm tra PNG trực tiếp';
    var t0 = (new Date()).getTime();

    fetch.fetch({
      url: base + '/test/png',
      method: 'GET',
      responseType: 'text',
      success: function (res) {
        var fetchMs = (new Date()).getTime() - t0;
        var b64 = (res && typeof res.data === 'string') ? res.data : '';
        self.probeSeq = self.probeSeq + 1;
        var nextUri = 'internal://app/pr_img_' + self.probeSeq + '.png';

        writeRawBase64File(
          b64,
          nextUri,
          function (uri, rawBytes) {
            self.busy = false;
            var totalMs = (new Date()).getTime() - t0;
            var old = self.lastUri;
            self.lastUri = uri;
            self.probeImgSrc = uri;
            self.hasProbeImg = true;
            self.showOverlay = false;
            self.hideOverlay = true;
            self.line1 = 'PNG OK ' + rawBytes + 'B';
            self.line2 = 'B64 ' + b64.length + ' · ' + totalMs + 'ms (' + fetchMs + ')';
            if (old && old !== uri) {
              self.deleteFileSafe(old);
            }
          },
          function (errTag, rawBytes) {
            self.busy = false;
            self.line1 = 'PNG ERR: ' + errTag;
            self.line2 = 'Raw ' + rawBytes + 'B';
          }
        );
      },
      fail: function (data, code) {
        self.busy = false;
        self.line1 = 'PNG FETCH FAIL=' + code;
        self.line2 = '';
      }
    });
  },

  onTestSize: function () {
    var self = this;
    if (this.busy) {
      return;
    }
    this.busy = true;
    var steps = [4, 6, 8];
    var results = [];
    this.line1 = 'Đang đo 4 / 6 / 8 KB...';
    this.line2 = '';

    function runStep(idx) {
      if (idx >= steps.length) {
        self.busy = false;
        self.line1 = 'Đo trần KB xong:';
        self.line2 = results.join(' | ');
        return;
      }
      var kb = steps[idx];
      fetch.fetch({
        url: self.getBaseUrl() + '/test/size?kb=' + kb,
        method: 'GET',
        responseType: 'text',
        success: function (res) {
          var got = (res && typeof res.data === 'string') ? res.data.length : 0;
          results.push(kb + 'K:' + (got >= kb * 1024 ? 'OK' : got));
          self.line2 = results.join(' | ');
          self.sizeTimer = setTimeout(function () {
            self.sizeTimer = null;
            runStep(idx + 1);
          }, 800);
        },
        fail: function (data, code) {
          results.push(kb + 'K:E' + code);
          self.line2 = results.join(' | ');
          self.sizeTimer = setTimeout(function () {
            self.sizeTimer = null;
            runStep(idx + 1);
          }, 800);
        }
      });
    }

    runStep(0);
  }
};
