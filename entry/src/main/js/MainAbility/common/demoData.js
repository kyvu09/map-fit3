// Vector map dataset & realistic navigation simulator (ES5 strict, no RegExp)
// World coordinate system: local meters (x = East, y = North)
// Anchor at (0, 0) = intersection of Dong Khoi / Hang Bai approaching Pho Trang Tien

var MAP_AREAS = [
  // Ho Hoan Kiem water body (north-west of Trang Tien)
  {
    kind: 'water',
    x: -360,
    y: 230,
    w: 220,
    h: 340
  },
  // Small park block east of Trang Tien
  {
    kind: 'park',
    x: 245,
    y: 220,
    w: 115,
    h: 130
  },
  // Subtle dark building blocks for visual depth
  { kind: 'block', x: -165, y: -110, w: 120, h: 110 },
  { kind: 'block', x: 45, y: -110, w: 120, h: 110 },
  { kind: 'block', x: -165, y: 205, w: 115, h: 110 },
  { kind: 'block', x: 55, y: 205, w: 135, h: 110 },
  { kind: 'block', x: 255, y: -60, w: 105, h: 185 }
];

// Road tiers:
// 1 = Major arterial (warm cream/yellowish-tan like reference top-right road)
// 2 = Primary city street (wide light gray with dashed center markings)
// 3 = Secondary street (medium gray)
// 4 = Narrow alley / lane (dark sharp line like reference background alleys)
var MAP_ROADS = [
  // Tier 1: Major diagonal boulevard north-east (gives exact look of reference image)
  { tier: 1, pts: [[-120, 360], [180, 270], [440, 195]] },
  { tier: 1, pts: [[210, -280], [210, 150], [215, 420]] },

  // Tier 2: Main grid streets
  // North-South main street (Hang Bai / Dinh Tien Hoang axis, x = 0)
  { tier: 2, pts: [[0, -320], [0, 150], [0, 440]] },
  // East-West Pho Trang Tien (y = 150)
  { tier: 2, pts: [[-380, 150], [0, 150], [210, 150], [450, 150]] },
  // East-West parallel street south (Dong Khoi / Hai Ba Trung, y = -15)
  { tier: 2, pts: [[-360, -15], [0, -15], [210, -15], [440, -15]] },
  // West North-South avenue (x = -195)
  { tier: 2, pts: [[-195, -300], [-195, 150], [-195, 420]] },
  // North East-West avenue (Ly Thai To / Dinh Le, y = 345)
  { tier: 2, pts: [[-360, 345], [0, 345], [215, 345], [440, 345]] },

  // Tier 3: Secondary connector streets
  { tier: 3, pts: [[-195, 72], [0, 72], [115, 72]] },
  { tier: 3, pts: [[115, -150], [115, 150], [115, 345]] },
  { tier: 3, pts: [[-98, -190], [-98, 150], [-98, 345]] },
  { tier: 3, pts: [[210, 62], [390, 62]] },
  { tier: 3, pts: [[-310, -155], [210, -155]] },

  // Tier 4: Dark alleys / fine urban grid (adds crisp map texture)
  { tier: 4, pts: [[48, 72], [48, 118], [92, 118]] },
  { tier: 4, pts: [[-54, 150], [-54, 225], [-18, 225]] },
  { tier: 4, pts: [[45, 18], [88, 18], [88, 65]] },
  { tier: 4, pts: [[-142, 20], [-142, 115]] },
  { tier: 4, pts: [[155, 150], [155, 255], [190, 255]] },
  { tier: 4, pts: [[-145, 240], [-70, 240], [-70, 305]] },
  { tier: 4, pts: [[260, 150], [260, 105], [320, 105]] },
  { tier: 4, pts: [[38, -85], [95, -85], [95, -40]] }
];

var MAP_LABELS = [
  { text: 'Dong Khoi', x: -102, y: -15 },
  { text: 'Trang Tien', x: 105, y: 162 },
  { text: 'Ly Thai To', x: 222, y: 245 },
  { text: 'Hang Bai', x: 12, y: 65 },
  { text: 'Ho Hoan Kiem', x: -245, y: 285 }
];

// Route definitions
// Each waypoint: { x, y, speedLimit, nextLimit, nextLimitDist, turnType, street, segSpeed }
// Route 0 starts right before Pho Trang Tien matching the reference screenshot!
var ROUTES = [
  {
    name: 'Trang Tien - Hoan Kiem',
    totalDistM: 3400,
    totalMin: 7,
    etaClock: '15:03',
    waypoints: [
      {
        x: 0,
        y: 0,
        speedLimit: 50,
        nextLimit: 40,
        nextLimitOffsetM: 250,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Tràng Tiền',
        segSpeed: 47
      },
      {
        x: 0,
        y: 150,
        speedLimit: 40,
        nextLimit: 40,
        nextLimitOffsetM: 0,
        turnType: 'left',
        instruction: 'Rẽ trái vào Phố Lý Thái Tổ',
        segSpeed: 38
      },
      {
        x: 210,
        y: 150,
        speedLimit: 40,
        nextLimit: 50,
        nextLimitOffsetM: 180,
        turnType: 'left',
        instruction: 'Rẽ trái vào Phố Đinh Lễ',
        segSpeed: 42
      },
      {
        x: 215,
        y: 345,
        speedLimit: 50,
        nextLimit: 30,
        nextLimitOffsetM: 200,
        turnType: 'left',
        instruction: 'Rẽ trái vào Đinh Tiên Hoàng',
        segSpeed: 45
      },
      {
        x: 0,
        y: 345,
        speedLimit: 30,
        nextLimit: 50,
        nextLimitOffsetM: 190,
        turnType: 'straight',
        instruction: 'Đi thẳng qua Ngã tư Tràng Tiền',
        segSpeed: 34
      },
      {
        x: 0,
        y: 150,
        speedLimit: 50,
        nextLimit: 50,
        nextLimitOffsetM: 0,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Đồng Khởi',
        segSpeed: 46
      },
      {
        x: 0,
        y: -15,
        speedLimit: 50,
        nextLimit: 40,
        nextLimitOffsetM: 150,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Ngô Quyền',
        segSpeed: 44
      },
      {
        x: -195,
        y: -15,
        speedLimit: 40,
        nextLimit: 50,
        nextLimitOffsetM: 160,
        turnType: 'right',
        instruction: 'Rẽ phải về Phố Tràng Tiền',
        segSpeed: 39
      },
      {
        x: -195,
        y: 150,
        speedLimit: 50,
        nextLimit: 50,
        nextLimitOffsetM: 0,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Hàng Bài',
        segSpeed: 48
      },
      {
        x: 0,
        y: 150,
        speedLimit: 50,
        nextLimit: 40,
        nextLimitOffsetM: 250,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Tràng Tiền',
        segSpeed: 47
      }
    ]
  },
  {
    name: 'Vòng quanh Bờ Hồ',
    totalDistM: 2100,
    totalMin: 5,
    etaClock: '15:18',
    waypoints: [
      {
        x: -195,
        y: -15,
        speedLimit: 40,
        nextLimit: 30,
        nextLimitOffsetM: 160,
        turnType: 'straight',
        instruction: 'Đi thẳng theo Đường Lê Thái Tổ',
        segSpeed: 36
      },
      {
        x: -195,
        y: 345,
        speedLimit: 30,
        nextLimit: 40,
        nextLimitOffsetM: 190,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Đinh Tiên Hoàng',
        segSpeed: 29
      },
      {
        x: 0,
        y: 345,
        speedLimit: 40,
        nextLimit: 50,
        nextLimitOffsetM: 180,
        turnType: 'right',
        instruction: 'Rẽ phải xuống Phố Hàng Bài',
        segSpeed: 43
      },
      {
        x: 0,
        y: -15,
        speedLimit: 50,
        nextLimit: 40,
        nextLimitOffsetM: 150,
        turnType: 'right',
        instruction: 'Rẽ phải vào Phố Hai Bà Trưng',
        segSpeed: 47
      },
      {
        x: -195,
        y: -15,
        speedLimit: 40,
        nextLimit: 30,
        nextLimitOffsetM: 160,
        turnType: 'straight',
        instruction: 'Đi thẳng theo Đường Lê Thái Tổ',
        segSpeed: 36
      }
    ]
  }
];

function computeHeadingDeg(dx, dy) {
  // 0 deg = North (+y), 90 deg = East (+x), 180 = South (-y), 270 = West (-x)
  var rad = Math.atan2(dx, dy);
  var deg = rad * 180 / Math.PI;
  if (deg < 0) {
    deg = deg + 360;
  }
  return deg;
}

function dist2D(ax, ay, bx, by) {
  var dx = bx - ax;
  var dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

function formatDistanceText(meters) {
  var m = Math.round(meters);
  if (m < 0) {
    m = 0;
  }
  if (m >= 1000) {
    var km = Math.round(m / 100) / 10;
    return km + ' km';
  }
  if (m >= 100) {
    m = Math.round(m / 10) * 10;
  } else if (m >= 20) {
    m = Math.round(m / 5) * 5;
  }
  return m + ' m';
}

function formatKmShort(meters) {
  var km = Math.round(meters / 100) / 10;
  if (km < 0.1) {
    km = 0.1;
  }
  var str = '' + km;
  if (str.indexOf('.') < 0) {
    str = str + '.0';
  }
  return str + ' km';
}

export function getRouteCount() {
  return ROUTES.length;
}

export function getRouteName(index) {
  var idx = index % ROUTES.length;
  if (idx < 0) {
    idx = 0;
  }
  return ROUTES[idx].name;
}

export function createDemoState(routeIndex) {
  var idx = routeIndex || 0;
  if (idx < 0 || idx >= ROUTES.length) {
    idx = 0;
  }
  return {
    routeIndex: idx,
    segIndex: 0,
    segProgressM: 0,
    traveledM: 0,
    tickCount: 0,
    headingDeg: 0,
    paused: false
  };
}

export function advanceDemoState(state, deltaSec) {
  var route = ROUTES[state.routeIndex];
  var wps = route.waypoints;
  if (!wps || wps.length < 2) {
    return;
  }
  var a = wps[state.segIndex];
  var b = wps[state.segIndex + 1];
  var segLen = dist2D(a.x, a.y, b.x, b.y);
  if (segLen < 1) {
    segLen = 1;
  }

  state.tickCount = state.tickCount + 1;
  if (!state.paused && deltaSec > 0) {
    // Smooth speed modulation for lifelike readout (+/- 2 km/h)
    var speedKmh = a.segSpeed + Math.round(Math.sin(state.tickCount * 0.25) * 2);
    var speedMs = speedKmh / 3.6;
    state.segProgressM = state.segProgressM + speedMs * deltaSec;
    state.traveledM = state.traveledM + speedMs * deltaSec;

    if (state.segProgressM >= segLen) {
      state.segProgressM = state.segProgressM - segLen;
      state.segIndex = state.segIndex + 1;
      if (state.segIndex >= wps.length - 1) {
        state.segIndex = 0;
        state.segProgressM = 0;
        state.traveledM = 0;
      }
    }
  }
}

export function jumpToNextManeuver(state) {
  var route = ROUTES[state.routeIndex];
  var wps = route.waypoints;
  state.segIndex = state.segIndex + 1;
  if (state.segIndex >= wps.length - 1) {
    state.segIndex = 0;
    state.traveledM = 0;
  }
  state.segProgressM = 0;
}

function lerpAngleDeg(currentDeg, targetDeg, factor) {
  var diff = targetDeg - currentDeg;
  while (diff > 180) {
    diff = diff - 360;
  }
  while (diff < -180) {
    diff = diff + 360;
  }
  var next = currentDeg + diff * factor;
  if (next < 0) {
    next = next + 360;
  }
  if (next >= 360) {
    next = next - 360;
  }
  return next;
}

// Build a normalized NavigationFrame consumed identically by Demo & Live API
export function buildDemoFrame(state) {
  var route = ROUTES[state.routeIndex];
  var wps = route.waypoints;
  var a = wps[state.segIndex];
  var b = wps[state.segIndex + 1];
  var segLen = dist2D(a.x, a.y, b.x, b.y);
  if (segLen < 1) {
    segLen = 1;
  }
  var t = state.segProgressM / segLen;
  if (t < 0) {
    t = 0;
  }
  if (t > 1) {
    t = 1;
  }

  var curX = a.x + (b.x - a.x) * t;
  var curY = a.y + (b.y - a.y) * t;
  var targetHeading = computeHeadingDeg(b.x - a.x, b.y - a.y);

  // On initial tick 0, snap heading directly so startup matches reference cleanly
  if (state.tickCount === 0) {
    state.headingDeg = targetHeading;
  } else {
    state.headingDeg = lerpAngleDeg(state.headingDeg, targetHeading, 0.35);
  }

  var remTurnM = segLen - state.segProgressM;
  var speedWave = state.tickCount === 0 ? 0 : Math.round(Math.sin(state.tickCount * 0.25) * 2);
  var speedNow = a.segSpeed + speedWave;
  if (state.paused) {
    speedNow = 0;
  }

  var nextLimDist = 0;
  if (a.nextLimit > 0 && a.nextLimit !== a.speedLimit && a.nextLimitOffsetM > 0) {
    nextLimDist = Math.round(a.nextLimitOffsetM - state.segProgressM);
    if (nextLimDist < 20) {
      nextLimDist = 20;
    }
  }

  // Remaining total distance & ETA
  var remTotalM = route.totalDistM - state.traveledM;
  if (remTotalM < 150) {
    remTotalM = 150;
  }
  var remMin = Math.max(1, Math.round(remTotalM / 485));
  if (state.tickCount === 0 && state.routeIndex === 0) {
    remMin = route.totalMin;
    remTotalM = route.totalDistM;
  }

  // Build route polylines: passedRoute (behind marker) and activeRoute (ahead of marker)
  var passedPts = [];
  if (state.segIndex > 0) {
    var prev = wps[state.segIndex - 1];
    passedPts.push([prev.x, prev.y]);
  } else {
    // Visual tail coming from south + east loop like reference screenshot
    if (state.routeIndex === 0) {
      passedPts.push([210, 120]);
      passedPts.push([210, -15]);
      passedPts.push([0, -15]);
    } else {
      passedPts.push([a.x, a.y - 120]);
    }
  }
  passedPts.push([a.x, a.y]);
  passedPts.push([curX, curY]);

  var activePts = [[curX, curY]];
  var k;
  var maxAhead = state.segIndex + 4;
  if (maxAhead > wps.length) {
    maxAhead = wps.length;
  }
  for (k = state.segIndex + 1; k < maxAhead; k++) {
    activePts.push([wps[k].x, wps[k].y]);
  }

  return {
    source: 'demo',
    etaText: remMin + ' phút · ' + formatKmShort(remTotalM) + ' · ' + route.etaClock,
    speedNow: speedNow,
    speedLimit: a.speedLimit,
    nextSpeedLimit: nextLimDist > 0 ? a.nextLimit : 0,
    nextLimitDistText: nextLimDist > 0 ? formatDistanceText(nextLimDist) : '',
    turnType: a.turnType,
    turnDistText: formatDistanceText(remTurnM),
    turnInstruction: a.instruction,
    posX: curX,
    posY: curY,
    headingDeg: state.headingDeg,
    areas: MAP_AREAS,
    roads: MAP_ROADS,
    labels: MAP_LABELS,
    passedRoute: passedPts,
    activeRoute: activePts
  };
}
