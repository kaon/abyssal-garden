// Shared by the browser page and Node's built-in tests.
(() => {
  const EARTH_RADIUS_METERS = 6371008.8;
  const PARK_CENTER = Object.freeze({ longitude: 114.19481, latitude: 22.32456 });
  const PLAY_RADIUS_METERS = 3000;
  const radians = (degrees) => degrees * Math.PI / 180;
  const degrees = (radiansValue) => radiansValue * 180 / Math.PI;

  function distanceMeters(lon1, lat1, lon2, lat2) {
    const phi1 = radians(lat1), phi2 = radians(lat2);
    const dPhi = phi2 - phi1, dLambda = radians(lon2 - lon1);
    const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
    return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, a)));
  }

  function clampToPlayArea(longitude, latitude, center = PARK_CENTER, radius = PLAY_RADIUS_METERS, out = [0, 0]) {
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
      out[0] = center.longitude; out[1] = center.latitude;
      return out;
    }
    const distance = distanceMeters(center.longitude, center.latitude, longitude, latitude);
    if (distance <= radius) { out[0] = longitude; out[1] = latitude; return out; }

    const phi1 = radians(center.latitude), lambda1 = radians(center.longitude);
    const phi2 = radians(latitude), lambda2 = radians(longitude);
    const bearing = Math.atan2(
      Math.sin(lambda2 - lambda1) * Math.cos(phi2),
      Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(lambda2 - lambda1)
    );
    const angularDistance = radius / EARTH_RADIUS_METERS;
    const sinPhi2 = Math.sin(phi1) * Math.cos(angularDistance) + Math.cos(phi1) * Math.sin(angularDistance) * Math.cos(bearing);
    const phi = Math.asin(sinPhi2);
    const lambda = lambda1 + Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(phi1),
      Math.cos(angularDistance) - Math.sin(phi1) * Math.sin(phi)
    );
    out[0] = degrees(lambda); out[1] = degrees(phi);
    return out;
  }

  function formatStatus(mode, distanceKm, radiusMeters = PLAY_RADIUS_METERS) {
    const label = mode === 'fly' ? 'Fly' : 'Walk';
    return `${label} · ${distanceKm.toFixed(2)} / ${(radiusMeters / 1000).toFixed(2)} km from the park`;
  }

  globalThis.KaiTakNavigation = Object.freeze({ PARK_CENTER, PLAY_RADIUS_METERS, distanceMeters, clampToPlayArea, formatStatus });
})();
