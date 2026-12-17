// Ultra-lightweight Vector Map Renderer for Huawei Watch Fit 3 (LiteOS / ACELite)
// Optimized for minimal LiteOS heap & CPU usage:
// - Single canvas, ~18 stroke calls per frame
// - Always calls clearRect/cleanRect before redraw
// - Zero polygon fill(), zero fillText(), zero globalAlpha, zero arc() loops
// - Pure ES5, zero RegExp

var CANVAS_W = 408;
var CANVAS_H = 480;
var ANCHOR_X = 204;
var ANCHOR_Y = 266;

var ZOOM_SCALES = [0.70, 0.92, 1.22];

function getScaleForZoom(zoomLevel) {
  if (zoomLevel === 0) {
    return ZOOM_SCALES[0];
  }
  if (zoomLevel === 2) {
    return ZOOM_SCALES[2];
  }
  return ZOOM_SCALES[1];
}

export function clearCanvasBuffer(ctx, w, h) {
  try {
    if (typeof ctx.clearRect === 'function') {
      ctx.clearRect(0, 0, w, h);
      return 'clearRect';
    }
    if (typeof ctx.cleanRect === 'function') {
      ctx.cleanRect(0, 0, w, h);
      return 'cleanRect';
    }
  } catch (e) {
    return 'clearErr';
  }
  return 'fillOnly';
}

function projectPoint(wx, wy, posX, posY, cosH, sinH, scale) {
  var dx = wx - posX;
  var dy = wy - posY;
  var rx = dx * cosH - dy * sinH;
  var ry = dx * sinH + dy * cosH;
  return [
    Math.round(ANCHOR_X + rx * scale),
    Math.round(ANCHOR_Y - ry * scale)
  ];
}

function isSegmentVisible(x1, y1, x2, y2) {
  var pad = 40;
  if (x1 < -pad && x2 < -pad) {
    return false;
  }
  if (x1 > CANVAS_W + pad && x2 > CANVAS_W + pad) {
    return false;
  }
  if (y1 < -pad && y2 < -pad) {
    return false;
  }
  if (y1 > CANVAS_H + pad && y2 > CANVAS_H + pad) {
    return false;
  }
  return true;
}

function projectPolyline(worldPts, posX, posY, cosH, sinH, scale) {
  var out = [];
  var i;
  for (i = 0; i < worldPts.length; i++) {
    out.push(projectPoint(worldPts[i][0], worldPts[i][1], posX, posY, cosH, sinH, scale));
  }
  return out;
}

function strokePolyline(ctx, screenPts, color, width) {
  if (!screenPts || screenPts.length < 2) {
    return;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;

  var i;
  var p1;
  var p2;
  var started = false;
  ctx.beginPath();
  for (i = 0; i < screenPts.length - 1; i++) {
    p1 = screenPts[i];
    p2 = screenPts[i + 1];
    if (isSegmentVisible(p1[0], p1[1], p2[0], p2[1])) {
      if (!started) {
        ctx.moveTo(p1[0], p1[1]);
        started = true;
      }
      ctx.lineTo(p2[0], p2[1]);
    } else if (started) {
      ctx.stroke();
      ctx.beginPath();
      started = false;
    }
  }
  if (started) {
    ctx.stroke();
  }
}

function drawRoads(ctx, roads, posX, posY, cosH, sinH, scale) {
  if (!roads || !roads.length) {
    return;
  }
  var projected = [];
  var i;
  for (i = 0; i < roads.length; i++) {
    projected.push({
      tier: roads[i].tier,
      pts: projectPolyline(roads[i].pts, posX, posY, cosH, sinH, scale)
    });
  }

  // Tier 4: Dark alleys
  for (i = 0; i < projected.length; i++) {
    if (projected[i].tier === 4) {
      strokePolyline(ctx, projected[i].pts, '#121417', 4);
    }
  }

  // Tier 3: Secondary streets
  for (i = 0; i < projected.length; i++) {
    if (projected[i].tier === 3) {
      strokePolyline(ctx, projected[i].pts, '#3B4047', 8);
    }
  }

  // Tier 2: Primary city streets (single crisp light-gray pass)
  for (i = 0; i < projected.length; i++) {
    if (projected[i].tier === 2) {
      strokePolyline(ctx, projected[i].pts, '#585E66', 14);
    }
  }

  // Tier 1: Major arterials (warm pale-gold road like reference top-right)
  for (i = 0; i < projected.length; i++) {
    if (projected[i].tier === 1) {
      strokePolyline(ctx, projected[i].pts, '#A89E76', 10);
    }
  }
}

function drawRoutes(ctx, frame, posX, posY, cosH, sinH, scale) {
  if (frame.passedRoute && frame.passedRoute.length >= 2) {
    var pPts = projectPolyline(frame.passedRoute, posX, posY, cosH, sinH, scale);
    strokePolyline(ctx, pPts, '#7D8999', 10);
  }

  if (frame.activeRoute && frame.activeRoute.length >= 2) {
    var aPts = projectPolyline(frame.activeRoute, posX, posY, cosH, sinH, scale);
    // Outer soft blue border + vibrant core (2 lightweight stroke passes)
    strokePolyline(ctx, aPts, '#4B8BE8', 16);
    strokePolyline(ctx, aPts, '#1D6FF2', 10);
  }
}

export function renderNavigationMap(ctx, frame, viewOptions) {
  if (!ctx || !frame) {
    return 'noCtx';
  }
  var headingUp = viewOptions && viewOptions.headingUp === false ? false : true;
  var zoomLevel = viewOptions && typeof viewOptions.zoomLevel === 'number' ? viewOptions.zoomLevel : 1;
  var scale = getScaleForZoom(zoomLevel);

  var mapHeadingDeg = headingUp ? (frame.headingDeg || 0) : 0;
  var headingRad = mapHeadingDeg * Math.PI / 180;
  var cosH = Math.cos(headingRad);
  var sinH = Math.sin(headingRad);
  var posX = frame.posX || 0;
  var posY = frame.posY || 0;

  // 1. Clear command buffer & fill dark map background
  var clearMode = clearCanvasBuffer(ctx, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#1E2023';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // 2. Vector road network (~16 stroke calls)
  drawRoads(ctx, frame.roads, posX, posY, cosH, sinH, scale);

  // 3. Passed & active blue navigation route (~3 stroke calls)
  drawRoutes(ctx, frame, posX, posY, cosH, sinH, scale);

  return clearMode;
}
