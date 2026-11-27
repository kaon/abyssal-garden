(() => {
  const $ = (id) => document.getElementById(id);
  const { PARK_CENTER, PLAY_RADIUS_METERS, clampToPlayArea, distanceMeters, formatStatus } = KaiTakNavigation;
  const message = $('message'), stats = $('stats'), canvasHost = $('cesiumContainer'), modeButton = $('mode'), startButton = $('start');
  const apiKey = (window.KAI_TAK_API_KEY || '').trim();
  const KEY_PLACEHOLDER = 'PASTE_OPEN3DHK_API_KEY_HERE';
  const hasKey = apiKey !== '' && apiKey !== KEY_PLACEHOLDER;
  const tileUrl = `https://data.map.gov.hk/api/3d-data/3dtiles/f2/tileset.json?key=${encodeURIComponent(apiKey)}`;
  const WALK_HEIGHT = 1.7, WALK_SPEED = 3.2, SPRINT_SPEED = 5.8, FLY_SPEED = 18, FLY_SPRINT_SPEED = 55;
  const MAX_STEP_UP = 2.2, MAX_STEP_DOWN = 3.5, FLY_CLEARANCE = 2;
  const METRES_PER_DEGREE = Math.PI * 6371008.8 / 180;
  const DEG = Math.PI / 180;
  let viewer, tileset, mode = 'walk', locked = false, lastTime = 0, lastHud = 0, groundReady = false;
  const keys = new Set();
  const player = { longitude: PARK_CENTER.longitude, latitude: PARK_CENTER.latitude, ground: 5, height: 6.7, heading: 0, pitch: -0.12 };

  // Scratch objects, reused every frame to avoid allocations.
  let sampleCarto, cameraCartesian, cameraOrientation;
  const clamped = [0, 0];
  const probe = [0, 0];

  const setMessage = (text, error = false) => {
    message.textContent = text;
    message.classList.toggle('error', error);
  };
  const updateHud = () => {
    const distanceKm = distanceMeters(PARK_CENTER.longitude, PARK_CENTER.latitude, player.longitude, player.latitude) / 1000;
    stats.textContent = formatStatus(mode, distanceKm, PLAY_RADIUS_METERS);
  };
  const setMode = (next) => {
    mode = next === 'fly' ? 'fly' : 'walk';
    modeButton.textContent = `Mode: ${mode === 'walk' ? 'Walk' : 'Fly'}`;
    updateHud();
  };
  // Returns the surface height at a position, or NaN while tiles there are not loaded.
  const sampledGround = (longitude, latitude) => {
    if (!tileset || !viewer) return NaN;
    sampleCarto.longitude = longitude * DEG;
    sampleCarto.latitude = latitude * DEG;
    sampleCarto.height = 0;
    const height = tileset.getHeight(sampleCarto, viewer.scene);
    return Number.isFinite(height) ? height : NaN;
  };
  const applyCamera = () => {
    if (!Number.isFinite(player.longitude + player.latitude + player.height + player.heading + player.pitch)) return;
    Cesium.Cartesian3.fromDegrees(player.longitude, player.latitude, player.height, undefined, cameraCartesian);
    cameraOrientation.heading = player.heading;
    cameraOrientation.pitch = player.pitch;
    cameraOrientation.roll = 0;
    viewer.camera.setView({ destination: cameraCartesian, orientation: cameraOrientation });
  };

  async function loadMap() {
    if (!window.Cesium) {
      setMessage('CesiumJS could not load. Check your internet connection and reload.', true);
      startButton.disabled = true;
      return;
    }
    if (!hasKey) {
      setMessage('Add your Open3Dhk API key in window.KAI_TAK_API_KEY in this HTML to load map tiles.', true);
      startButton.disabled = true;
      return;
    }
    try {
      viewer = new Cesium.Viewer('cesiumContainer', {
        animation: false, timeline: false, baseLayerPicker: false, baseLayer: false, imageryProvider: false,
        geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false,
        fullscreenButton: false, infoBox: false, selectionIndicator: false, shadows: false,
        terrainProvider: new Cesium.EllipsoidTerrainProvider()
      });
      sampleCarto = new Cesium.Cartographic();
      cameraCartesian = new Cesium.Cartesian3();
      cameraOrientation = { heading: 0, pitch: 0, roll: 0 };
      viewer.scene.screenSpaceCameraController.enableInputs = false;
      viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#192936');
      viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#9fc4d7');
      viewer.scene.globe.show = true;
      applyCamera();
      viewer.scene.preUpdate.addEventListener(() => updatePlayer(performance.now()));
      setMessage('Connecting to Open3Dhk map tiles…');
      startButton.disabled = true;
      tileset = await Cesium.Cesium3DTileset.fromUrl(tileUrl, {
        maximumScreenSpaceError: 12,
        cacheBytes: 512 * 1024 * 1024,
        dynamicScreenSpaceError: true
      });
      viewer.scene.primitives.add(tileset);
      setMessage('Map loaded · Walk or Fly within 3 km of Kai Tak Sports Park');
      startButton.disabled = false;
      applyCamera();
    } catch (error) {
      console.error('Kai Tak 3D map failed:', error);
      setMessage('The 3D map failed to start or load. Check the API key, internet connection, and browser support.', true);
    }
  }

  function switchMode() { setMode(mode === 'walk' ? 'fly' : 'walk'); }
  modeButton.addEventListener('click', switchMode);
  startButton.addEventListener('click', () => {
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

  // Tries to move to (lon, lat) on foot. Accepts the step only if the ground there is
  // loaded and neither a wall (sharp rise) nor a cliff (sharp drop).
  function tryWalkTo(longitude, latitude) {
    clampToPlayArea(longitude, latitude, PARK_CENTER, PLAY_RADIUS_METERS, probe);
    const ground = sampledGround(probe[0], probe[1]);
    if (Number.isNaN(ground)) return false;
    if (ground > player.ground + MAX_STEP_UP || ground < player.ground - MAX_STEP_DOWN) return false;
    player.longitude = probe[0];
    player.latitude = probe[1];
    player.ground = ground;
    return true;
  }

  function updatePlayer(time) {
    if (!viewer) return;
    const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
    lastTime = time;
    if (dt > 0 && tileset && document.body.classList.contains('playing')) {
      if (!groundReady) {
        // First valid sample puts the player on the ground; wait until tiles near the park have loaded.
        const ground = sampledGround(player.longitude, player.latitude);
        if (Number.isNaN(ground)) { setMessage('Waiting for map tiles at your position…'); return; }
        groundReady = true;
        player.ground = ground;
        player.height = ground + WALK_HEIGHT;
        setMessage('Map loaded · Walk or Fly within 3 km of Kai Tak Sports Park');
      }
      const forward = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
      const strafe = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      const length = Math.hypot(forward, strafe) || 1;
      const speed = mode === 'walk' ? (keys.has('shift') ? SPRINT_SPEED : WALK_SPEED) : (keys.has('shift') ? FLY_SPRINT_SPEED : FLY_SPEED);
      const moveForward = forward / length * speed * dt, moveRight = strafe / length * speed * dt;
      const east = Math.sin(player.heading) * moveForward + Math.cos(player.heading) * moveRight;
      const north = Math.cos(player.heading) * moveForward - Math.sin(player.heading) * moveRight;
      const lonPerMetre = 1 / (METRES_PER_DEGREE * Math.max(0.05, Math.cos(player.latitude * DEG)));
      const latPerMetre = 1 / METRES_PER_DEGREE;
      const dLon = east * lonPerMetre, dLat = north * latPerMetre;

      if (mode === 'walk') {
        if ((east !== 0 || north !== 0) && !tryWalkTo(player.longitude + dLon, player.latitude + dLat)) {
          // Blocked: slide along the wall using each axis on its own.
          if (east !== 0) tryWalkTo(player.longitude + dLon, player.latitude);
          if (north !== 0) tryWalkTo(player.longitude, player.latitude + dLat);
        }
        // Ease the eye height so steps and slopes do not snap the camera.
        const target = player.ground + WALK_HEIGHT;
        player.height += (target - player.height) * Math.min(1, dt * 12);
      } else {
        clampToPlayArea(player.longitude + dLon, player.latitude + dLat, PARK_CENTER, PLAY_RADIUS_METERS, clamped);
        player.longitude = clamped[0];
        player.latitude = clamped[1];
        // Keep the floor following the surface (terrain, rooftops) below the player.
        const ground = sampledGround(player.longitude, player.latitude);
        if (!Number.isNaN(ground)) player.ground = ground;
        const vertical = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
        player.height = Math.max(player.ground + FLY_CLEARANCE, player.height + vertical * speed * dt);
      }
      applyCamera();
    }
    if (time - lastHud > 250) {
      lastHud = time;
      updateHud();
    }
  }

  loadMap();
})();
