export const KAABA_LAT = 21.422487;
export const KAABA_LON = 39.826206;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371.0088;

const COMPASS_LABELS_ID = [
  'Utara',
  'Timur Laut',
  'Timur',
  'Tenggara',
  'Selatan',
  'Barat Daya',
  'Barat',
  'Barat Laut',
];

/**
 * Exact spherical trigonometry forward azimuth (bearing) from (lat, lon) to the Ka'bah in Mecca.
 * Returns degrees in [0, 360) clockwise from true North.
 */
export function computeQiblaBearing(lat, lon) {
  const phi1 = Number(lat) * DEG_TO_RAD;
  const phi2 = KAABA_LAT * DEG_TO_RAD;
  const deltaLambda = (KAABA_LON - Number(lon)) * DEG_TO_RAD;

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);

  const raw = Math.atan2(y, x) * RAD_TO_DEG;
  return (raw + 360) % 360;
}

/**
 * Great-circle Haversine distance from (lat, lon) to the Ka'bah in kilometers (rounded integer).
 */
export function computeDistanceToKaabaKm(lat, lon) {
  const phi1 = Number(lat) * DEG_TO_RAD;
  const phi2 = KAABA_LAT * DEG_TO_RAD;
  const dPhi = (KAABA_LAT - Number(lat)) * DEG_TO_RAD;
  const dLambda = (KAABA_LON - Number(lon)) * DEG_TO_RAD;

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_RADIUS_KM * c);
}

/**
 * Shortest signed rotation angle from currentDeg to targetDeg in (-180, 180].
 * Positive means turn clockwise (ke kanan); negative means counter-clockwise (ke kiri).
 */
export function normalizeAngleDelta(targetDeg, currentDeg) {
  const raw = ((Number(targetDeg) - Number(currentDeg)) % 360 + 540) % 360 - 180;
  return raw === -180 ? 180 : raw;
}

export function computeCompassRotation(qiblaBearing, deviceHeading) {
  if (deviceHeading === null || deviceHeading === undefined || !Number.isFinite(Number(deviceHeading))) {
    return {
      hasSensor: false,
      delta: 0,
      absDelta: 0,
      isAligned: false,
      dialRotation: 0,
      needleRotation: qiblaBearing,
    };
  }
  const heading = ((Number(deviceHeading) % 360) + 360) % 360;
  const delta = normalizeAngleDelta(qiblaBearing, heading);
  const absDelta = Math.abs(delta);
  return {
    hasSensor: true,
    delta,
    absDelta,
    isAligned: absDelta <= 5,
    dialRotation: -heading,
    needleRotation: ((qiblaBearing - heading) % 360 + 360) % 360,
  };
}

export function formatCompassDirectionID(deg) {
  const norm = ((Number(deg) % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return COMPASS_LABELS_ID[idx];
}
