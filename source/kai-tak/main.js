(() => {
  const $ = (id) => document.getElementById(id);
  const { PARK_CENTER, PLAY_RADIUS_METERS, clampToPlayArea, distanceMeters, formatStatus } = KaiTakNavigation;
  const message = $('message'), stats = $('stats'), canvasHost = $('cesiumContainer'), modeButton = $('mode');
  const apiKey = (window.KAI_TAK_API_KEY || '').trim();
  const KEY_PLACEHOLDER = 'PASTE_OPEN3DHK_API_KEY_HERE';
  const tileUrl = `https://data.map.gov.hk/api/3d-data/3dtiles/f2/tileset.json?key=${encodeURIComponent(apiKey)}`;
  const WALK_HEIGHT = 1.7, WALK_SPEED = 3.2, SPRINT_SPEED = 5.8, FLY_SPEED = 18, FLY_SPRINT_SPEED = 55;
  let viewer, tileset, mode = 'walk', locked = false, lastTime = 0, lastHud = 0;
  const keys = new Set();
  const player = { longitude: PARK_CENTER.longitude, latitude: PARK_CENTER.latitude, ground: 5, height: 6.7, heading: 0, pitch: -0.12 };

  const setMessage = (text, error = false) => {
    message.textContent = text;
    message.classList.toggle('error', error);
  };
  const setMode = (next) => {
    mode = next === 'fly' ? 'fly' : 'walk';
    modeButton.textContent = `Mode: ${mode === 'walk' ? 'Walk' : 'Fly'}`;
    const distanceKm = distanceMeters(PARK_CENTER.longitude, PARK_CENTER.latitude, player.longitude, player.latitude) / 1000;
    stats.textContent = formatStatus(mode, distanceKm, PLAY_RADIUS_METERS);
  };
  const cartographicAt = (longitude, latitude) => new Cesium.Cartographic(Cesium.Math.toRadians(longitude), Cesium.Math.toRadians(latitude));
  const sampledGround = (longitude, latitude) => {
    if (!tileset || !viewer) return player.ground;
    const height = tileset.getHeight(cartographicAt(longitude, latitude), viewer.scene);
    return Number.isFinite(height) ? height : player.ground;
  };
  const cameraPosition = () => Cesium.Cartesian3.fromDegrees(player.longitude, player.latitude, player.height);

  async function loadMap() {
    if (!window.Cesium) {
      setMessage('CesiumJS could not load. Check your internet connection and reload.', true);
      return;
    }
    try {
      viewer = new Cesium.Viewer('cesiumContainer', {
        animation: false, timeline: false, baseLayerPicker: false, baseLayer: false, imageryProvider: false,
        geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false,
        fullscreenButton: false, infoBox: false, selectionIndicator: false, shadows: false,
        terrainProvider: new Cesium.EllipsoidTerrainProvider()
      });
      viewer.scene.screenSpaceCameraController.enableInputs = false;
      viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#192936');
      viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#9fc4d7');
      viewer.scene.globe.show = true;
      viewer.camera.setView({ destination: cameraPosition(), orientation: { heading: player.heading, pitch: player.pitch, roll: 0 } });
      viewer.scene.preUpdate.addEventListener(() => updatePlayer(performance.now()));
      if (!apiKey || apiKey === KEY_PLACEHOLDER) {
        setMessage('Add your Open3Dhk API key in window.KAI_TAK_API_KEY in this HTML to load map tiles.', true);
        return;
      }
      setMessage('Connecting to Open3Dhk map tiles…');
      tileset = await Cesium.Cesium3DTileset.fromUrl(tileUrl, {
        maximumScreenSpaceError: 12,
        cacheBytes: 512 * 1024 * 1024,
        dynamicScreenSpaceError: true
      });
      viewer.scene.primitives.add(tileset);
      setMessage('Map loaded · Walk or Fly within 3 km of Kai Tak Sports Park');
      player.ground = sampledGround(player.longitude, player.latitude);
      player.height = player.ground + WALK_HEIGHT;
      viewer.camera.setView({ destination: cameraPosition(), orientation: { heading: player.heading, pitch: player.pitch, roll: 0 } });
    } catch (error) {
      console.error('Kai Tak 3D map failed:', error);
      setMessage('The 3D map failed to start or load. Check the API key, internet connection, and browser support.', true);
    }
  }

  function switchMode() { setMode(mode === 'walk' ? 'fly' : 'walk'); }
  modeButton.addEventListener('click', switchMode);
  $('start').addEventListener('click', () => {
    document.body.classList.add('playing');
    if (viewer && viewer.canvas.requestPointerLock) viewer.canvas.requestPointerLock();
  });
  canvasHost.addEventListener('click', () => {
    if (document.body.classList.contains('playing') && viewer && viewer.canvas.requestPointerLock) viewer.canvas.requestPointerLock();
  });
  document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === (viewer && viewer.canvas); });
  document.addEventListener('mousemove', (event) => {
    if (!locked) return;
    player.heading += event.movementX * 0.0022;
    player.pitch = Math.max(-1.35, Math.min(0.55, player.pitch - event.movementY * 0.0018));
  });
  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'e', 'q', 'shift'].includes(key)) { keys.add(key); event.preventDefault(); }
    if (key === 'v' && !event.repeat) switchMode();
  });
  document.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  function updatePlayer(time) {
    if (!viewer) return;
    const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
    lastTime = time;
    if (dt > 0 && document.body.classList.contains('playing')) {
      const forward = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
      const strafe = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      const length = Math.hypot(forward, strafe) || 1;
      const speed = mode === 'walk' ? (keys.has('shift') ? SPRINT_SPEED : WALK_SPEED) : (keys.has('shift') ? FLY_SPRINT_SPEED : FLY_SPEED);
      const moveForward = forward / length * speed * dt, moveRight = strafe / length * speed * dt;
      const east = Math.sin(player.heading) * moveForward + Math.cos(player.heading) * moveRight;
      const north = Math.cos(player.heading) * moveForward - Math.sin(player.heading) * moveRight;
      const metresPerDegree = Math.PI * 6371008.8 / 180;
      const candidateLon = player.longitude + east / (metresPerDegree * Math.max(0.05, Math.cos(Cesium.Math.toRadians(player.latitude))));
      const candidateLat = player.latitude + north / metresPerDegree;
      const [boundedLon, boundedLat] = clampToPlayArea(candidateLon, candidateLat);

      if (mode === 'walk') {
        const nextGround = sampledGround(boundedLon, boundedLat);
        // Treat a sharp upward surface jump as a wall; small changes follow slopes and steps.
        if (nextGround <= player.ground + 2.2) {
          player.longitude = boundedLon;
          player.latitude = boundedLat;
          player.ground = nextGround;
        }
        player.height = player.ground + WALK_HEIGHT;
      } else {
        player.longitude = boundedLon;
        player.latitude = boundedLat;
        const vertical = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
        player.height = Math.max(player.ground + 2, player.height + vertical * speed * dt);
      }
      viewer.camera.setView({ destination: cameraPosition(), orientation: { heading: player.heading, pitch: player.pitch, roll: 0 } });
    }
    if (time - lastHud > 250) {
      lastHud = time;
      const distanceKm = distanceMeters(PARK_CENTER.longitude, PARK_CENTER.latitude, player.longitude, player.latitude) / 1000;
      stats.textContent = formatStatus(mode, distanceKm, PLAY_RADIUS_METERS);
    }
  }

  loadMap();
})();
