// Ultra-lightweight Navigation Dataset & Simulator for Huawei Watch Fit 3 (LiteOS)
// Zero-canvas architecture inspired by G Navigation: uses pre-rendered UIImage tiles
// + smooth vertical panning + crisp PNG maneuver icons. ES5 strict, zero RegExp.

var ARROW_ICON_MAP = {
  right: 'common/icons/turn_right.png',
  left: 'common/icons/turn_left.png',
  straight: 'common/icons/turn_straight.png',
  slight_right: 'common/icons/turn_slight_right.png',
  slight_left: 'common/icons/turn_slight_left.png',
  uturn: 'common/icons/turn_uturn.png',
  roundabout: 'common/icons/turn_roundabout.png',
  arrive: 'common/icons/turn_arrive.png'
};

var MAP_TILE_BY_TURN = {
  right: 'common/maps/map_right.png',
  slight_right: 'common/maps/map_right.png',
  left: 'common/maps/map_left.png',
  slight_left: 'common/maps/map_left.png',
  straight: 'common/maps/map_straight.png',
  roundabout: 'common/maps/map_roundabout.png',
  uturn: 'common/maps/map_left.png',
  arrive: 'common/maps/map_straight.png'
};

var ROUTES = [
  {
    name: 'Tràng Tiền - Hoàn Kiếm',
    totalDistM: 3400,
    totalMin: 7,
    etaClock: '15:03',
    legs: [
      {
        mapSrc: 'common/maps/map_right.png',
        turnType: 'right',
        distM: 150,
        speedLimit: 50,
        nextLimit: 40,
        nextLimitOffsetM: 250,
        segSpeed: 47,
        instruction: 'Rẽ phải vào Phố Tràng Tiền'
      },
      {
        mapSrc: 'common/maps/map_roundabout.png',
        turnType: 'roundabout',
        distM: 220,
        speedLimit: 40,
        nextLimit: 40,
        nextLimitOffsetM: 0,
        segSpeed: 38,
        instruction: 'Vào vòng xuyến Nhà Hát Lớn'
      },
      {
        mapSrc: 'common/maps/map_left.png',
        turnType: 'left',
        distM: 180,
        speedLimit: 40,
        nextLimit: 50,
        nextLimitOffsetM: 210,
        segSpeed: 43,
        instruction: 'Rẽ trái vào Phố Lý Thái Tổ'
      },
      {
        mapSrc: 'common/maps/map_straight.png',
        turnType: 'straight',
        distM: 260,
        speedLimit: 50,
        nextLimit: 30,
        nextLimitOffsetM: 190,
        segSpeed: 46,
        instruction: 'Đi thẳng theo Đinh Tiên Hoàng'
      },
      {
        mapSrc: 'common/maps/map_left.png',
        turnType: 'left',
        distM: 140,
        speedLimit: 30,
        nextLimit: 50,
        nextLimitOffsetM: 160,
        segSpeed: 33,
        instruction: 'Rẽ trái về Phố Hàng Bài'
      }
    ]
  },
  {
    name: 'Vòng quanh Bờ Hồ',
    totalDistM: 2100,
    totalMin: 5,
    etaClock: '15:18',
    legs: [
      {
        mapSrc: 'common/maps/map_straight.png',
        turnType: 'straight',
        distM: 240,
        speedLimit: 40,
        nextLimit: 30,
        nextLimitOffsetM: 180,
        segSpeed: 36,
        instruction: 'Đi thẳng theo Lê Thái Tổ'
      },
      {
        mapSrc: 'common/maps/map_right.png',
        turnType: 'right',
        distM: 170,
        speedLimit: 30,
        nextLimit: 40,
        nextLimitOffsetM: 190,
        segSpeed: 29,
        instruction: 'Rẽ phải vào Đinh Tiên Hoàng'
      },
      {
        mapSrc: 'common/maps/map_right.png',
        turnType: 'right',
        distM: 190,
        speedLimit: 40,
        nextLimit: 50,
        nextLimitOffsetM: 200,
        segSpeed: 42,
        instruction: 'Rẽ phải xuống Phố Hàng Bài'
      },
      {
        mapSrc: 'common/maps/map_roundabout.png',
        turnType: 'roundabout',
        distM: 160,
        speedLimit: 50,
        nextLimit: 40,
        nextLimitOffsetM: 150,
        segSpeed: 46,
        instruction: 'Ra lối thứ 2 về Tràng Thi'
      }
    ]
  }
];

export function getArrowIconForTurn(turnType) {
  if (turnType && ARROW_ICON_MAP[turnType]) {
    return ARROW_ICON_MAP[turnType];
  }
  return ARROW_ICON_MAP.straight;
}

export function getDefaultMapForTurn(turnType) {
  if (turnType && MAP_TILE_BY_TURN[turnType]) {
    return MAP_TILE_BY_TURN[turnType];
  }
  return MAP_TILE_BY_TURN.straight;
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
    legIndex: 0,
    legProgressM: 0,
    traveledM: 0,
    tickCount: 0,
    paused: false
  };
}

export function advanceDemoState(state, deltaSec) {
  var route = ROUTES[state.routeIndex];
  var legs = route.legs;
  if (!legs || !legs.length) {
    return;
  }
  var leg = legs[state.legIndex];
  state.tickCount = state.tickCount + 1;

  if (!state.paused && deltaSec > 0) {
    var speedWave = (state.tickCount % 4 === 2) ? 2 : ((state.tickCount % 4 === 0) ? -1 : 0);
    var speedKmh = leg.segSpeed + speedWave;
    var speedMs = speedKmh / 3.6;
    state.legProgressM = state.legProgressM + speedMs * deltaSec;
    state.traveledM = state.traveledM + speedMs * deltaSec;

    if (state.legProgressM >= leg.distM - 12) {
      state.legProgressM = 0;
      state.legIndex = state.legIndex + 1;
      if (state.legIndex >= legs.length) {
        state.legIndex = 0;
        state.traveledM = 0;
      }
    }
  }
}

export function jumpToNextManeuver(state) {
  var route = ROUTES[state.routeIndex];
  var legs = route.legs;
  state.legIndex = state.legIndex + 1;
  if (state.legIndex >= legs.length) {
    state.legIndex = 0;
    state.traveledM = 0;
  }
  state.legProgressM = 0;
}

export function buildDemoFrame(state) {
  var route = ROUTES[state.routeIndex];
  var leg = route.legs[state.legIndex];
  var remTurnM = leg.distM - state.legProgressM;
  if (remTurnM < 10) {
    remTurnM = 10;
  }

  var ratio = state.legProgressM / leg.distM;
  if (ratio < 0) {
    ratio = 0;
  }
  if (ratio > 1) {
    ratio = 1;
  }

  var speedWave = state.tickCount === 0 ? 0 : ((state.tickCount % 4 === 2) ? 2 : ((state.tickCount % 4 === 0) ? -1 : 0));
  var speedNow = state.paused ? 0 : (leg.segSpeed + speedWave);

  var nextLimDist = 0;
  if (leg.nextLimit > 0 && leg.nextLimit !== leg.speedLimit && leg.nextLimitOffsetM > 0) {
    nextLimDist = Math.round(leg.nextLimitOffsetM - state.legProgressM);
    if (nextLimDist < 20) {
      nextLimDist = 20;
    }
  }

  var remTotalM = route.totalDistM - state.traveledM;
  if (remTotalM < 150) {
    remTotalM = 150;
  }
  var remMin = Math.max(1, Math.round(remTotalM / 485));
  if (state.tickCount === 0 && state.routeIndex === 0) {
    remMin = route.totalMin;
    remTotalM = route.totalDistM;
  }

  return {
    source: 'demo',
    etaText: remMin + ' phút · ' + formatKmShort(remTotalM) + ' · ' + route.etaClock,
    speedNow: speedNow,
    speedLimit: leg.speedLimit,
    nextSpeedLimit: nextLimDist > 0 ? leg.nextLimit : 0,
    nextLimitDistText: nextLimDist > 0 ? formatDistanceText(nextLimDist) : '',
    turnType: leg.turnType,
    arrowSrc: getArrowIconForTurn(leg.turnType),
    turnDistText: formatDistanceText(remTurnM),
    turnInstruction: leg.instruction,
    mapSrc: leg.mapSrc,
    panRatio: ratio
  };
}
