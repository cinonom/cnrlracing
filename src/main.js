import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import QRCode from 'qrcode';
import { EnvironmentManager } from './environment.js';
import { F1Track } from './track.js';
import { F1Car, RemoteF1Car } from './car.js';
import { F1Hud } from './hud.js';
import { NetworkManager } from './network.js';
import { GamepadAndFFB } from './gamepad_ffb.js';
import { TrackRadar, updateLeaderboard } from './radar_leaderboard.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.2, 1200);

// Physics World
const world = new CANNON.World();
world.gravity.set(0, -9.81, 0);
world.broadphase = new CANNON.NaiveBroadphase();
world.defaultContactMaterial.friction = 0.25;
world.defaultContactMaterial.restitution = 0.2;

// Core Managers
const envManager = new EnvironmentManager(scene, renderer);
const track = new F1Track(scene, world, envManager);
const car = new F1Car(scene, world, track.getStartTransform());
const hud = new F1Hud();
const radar = new TrackRadar(document.getElementById('track-radar'), track.samples);
const gamepadFFB = new GamepadAndFFB();

// Camera state
const cameraModes = [
  { name: 'TAKİP', dist: 7.4, height: 2.8, lookAhead: 5.5 },
  { name: 'GENİŞ', dist: 11.5, height: 4.5, lookAhead: 6.5 },
  { name: 'KOKPİT', dist: -0.15, height: 0.92, lookAhead: 14.0 },
];
let camModeIndex = 0;
const camPosSmooth = new THREE.Vector3(0, 5, 100);
const camLookSmooth = new THREE.Vector3(0, 1, 80);

// Controls State
const controls = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  handbrake: false,
  analogSteer: 0,
  analogThrottle: 0,
  analogBrake: 0,
};

let mobileState = { steer: 0, throttle: 0, brake: 0, activeUntil: 0 };
let raceLocked = false;
let totalLaps = 3;
let myName = 'Pilot 1';
let myColor = '#dc142c';
let raceFinished = false;
let redFlagActive = false;
const remoteCars = new Map();

// UI Elements
const netStatusEl = document.getElementById('net-status');
const btnDayNight = document.getElementById('btn-daynight');
const dayNightIcon = document.getElementById('daynight-icon');
const dayNightLabel = document.getElementById('daynight-label');
const btnCamera = document.getElementById('btn-camera');
const cameraLabel = document.getElementById('camera-label');
const btnReset = document.getElementById('btn-reset');
const btnMobilePanel = document.getElementById('btn-mobile-panel');
const mobileBadge = document.getElementById('mobile-badge');
const mobileModal = document.getElementById('mobile-modal');
const settingsModal = document.getElementById('settings-modal');
const lobbyModal = document.getElementById('lobby-modal');
const lobbySetup = document.getElementById('lobby-setup');
const lobbyWaiting = document.getElementById('lobby-waiting');
const lobbyError = document.getElementById('lobby-error');
const lbPanel = document.getElementById('leaderboard');
const lbRows = document.getElementById('lb-rows');
const countdownOverlay = document.getElementById('countdown-overlay');
const countdownText = document.getElementById('countdown-text');
const f1Lights = Array.from(document.querySelectorAll('.f1-light'));
const redFlagBanner = document.getElementById('red-flag-banner');
const rfReasonEl = document.getElementById('rf-reason');

function toggleDayNight() {
  const isNight = envManager.toggle();
  car.setNightMode(isNight);
  dayNightIcon.textContent = isNight ? '🌙' : '☀️';
  dayNightLabel.textContent = isNight ? 'GECE' : 'GÜNDÜZ';
  btnDayNight.classList.toggle('night-active', isNight);
}

function cycleCamera() {
  camModeIndex = (camModeIndex + 1) % cameraModes.length;
  cameraLabel.textContent = cameraModes[camModeIndex].name;
}

function resetRaceCar(gridIndex = 0) {
  car.reset(gridIndex);
  lapStartTime = performance.now();
  passedMidSector = false;
}

// Modals & Buttons
btnDayNight.addEventListener('click', (e) => { toggleDayNight(); e.currentTarget.blur(); });
btnCamera.addEventListener('click', (e) => { cycleCamera(); e.currentTarget.blur(); });
btnReset.addEventListener('click', (e) => { resetRaceCar(0); e.currentTarget.blur(); });
btnMobilePanel.addEventListener('click', (e) => { mobileModal.classList.remove('hidden'); e.currentTarget.blur(); });
document.getElementById('close-mobile-modal').addEventListener('click', () => mobileModal.classList.add('hidden'));
document.getElementById('btn-settings').addEventListener('click', (e) => { settingsModal.classList.remove('hidden'); e.currentTarget.blur(); });
document.getElementById('close-settings-modal').addEventListener('click', () => settingsModal.classList.add('hidden'));
document.getElementById('btn-lobby').addEventListener('click', (e) => { lobbyModal.classList.remove('hidden'); e.currentTarget.blur(); });
document.getElementById('close-lobby-modal').addEventListener('click', () => lobbyModal.classList.add('hidden'));

// Settings Sliders
document.getElementById('rng-ffb').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  gamepadFFB.ffbIntensity = v / 100;
  document.getElementById('lbl-ffb').textContent = `${v}%`;
});
document.getElementById('rng-sens').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  gamepadFFB.sensitivity = v;
  document.getElementById('lbl-sens').textContent = `${v.toFixed(1)}x`;
});
document.getElementById('rng-dead').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  gamepadFFB.deadzone = v / 100;
  document.getElementById('lbl-dead').textContent = `${v}%`;
});

// Network Manager
function syncRemoteCarsWithRoom(room) {
  if (!room) return;
  const activeIds = new Set(room.players.map((p) => p.id));
  for (const [id, rc] of remoteCars.entries()) {
    if (!activeIds.has(id)) {
      rc.destroy();
      remoteCars.delete(id);
    }
  }
  for (const p of room.players) {
    if (p.id === net.clientId) continue;
    let rc = remoteCars.get(p.id);
    if (!rc) {
      rc = new RemoteF1Car(scene, world, p);
      remoteCars.set(p.id, rc);
    }
    rc.setGhostMode(room.ghostMode);
  }
}

function renderWaitingRoom(room) {
  document.getElementById('wait-room-code').textContent = room.code;
  document.getElementById('wait-laps').textContent = room.laps;
  document.getElementById('lb-room-code').textContent = `#${room.code}`;
  const isHost = room.hostId === net.clientId;
  document.getElementById('btn-start-race').style.display = isHost ? 'block' : 'none';
  const ghostCheck = document.getElementById('wait-ghost');
  ghostCheck.checked = room.ghostMode;
  ghostCheck.disabled = !isHost;
  const dmgCheck = document.getElementById('wait-damage');
  dmgCheck.checked = room.damageEnabled !== false;
  dmgCheck.disabled = !isHost;
  car.damageEnabled = room.damageEnabled !== false;

  document.getElementById('wait-players').innerHTML = room.players
    .map(
      (p) => `<div class="wait-player">
        <span class="lb-dot" style="background:${p.color}"></span>
        <strong>${p.name}</strong>
        ${p.id === room.hostId ? '<span style="color:#00e5ff;font-size:11px;margin-left:auto">KURUCU</span>' : ''}
      </div>`
    )
    .join('');
}

function startF1Countdown(room) {
  lobbyModal.classList.add('hidden');
  redFlagBanner.classList.add('hidden');
  redFlagActive = false;

  if (room) {
    lbPanel.classList.remove('hidden');
    totalLaps = room.laps;
    car.damageEnabled = room.damageEnabled !== false;
    const me = room.players.find((p) => p.id === net.clientId);
    resetRaceCar(me ? me.gridIndex : 0);
  } else {
    resetRaceCar(0);
  }

  currentLap = 1;
  raceFinished = false;
  raceLocked = true;
  countdownOverlay.classList.remove('hidden');
  f1Lights.forEach((l) => l.classList.remove('on'));
  track.setStartLights(0);
  countdownText.textContent = 'HAZIRLAN...';

  let step = 0;
  const iv = setInterval(() => {
    if (step < 5) {
      f1Lights[step].classList.add('on');
      track.setStartLights(step + 1);
      countdownText.textContent = `${5 - step}`;
      step++;
    } else {
      clearInterval(iv);
      f1Lights.forEach((l) => l.classList.remove('on'));
      track.setStartLights(0);
      countdownText.textContent = 'BAŞLA!';
      raceLocked = false;
      lapStartTime = performance.now();
      setTimeout(() => countdownOverlay.classList.add('hidden'), 900);
    }
  }, 850);
}

function handleRedFlag(reason, by) {
  if (redFlagActive) return;
  redFlagActive = true;
  raceLocked = true;
  rfReasonEl.textContent = `${reason} (${by}) — YARIŞ YENİDEN BAŞLATILIYOR...`;
  redFlagBanner.classList.remove('hidden');

  setTimeout(() => {
    redFlagBanner.classList.add('hidden');
    redFlagActive = false;
    startF1Countdown(net.room);
  }, 3200);
}

car.onTotaled = () => {
  if (net.room) {
    net.triggerRedFlag('AĞIR KAZA', myName);
  } else {
    handleRedFlag('AĞIR KAZA', myName);
  }
};

const net = new NetworkManager({
  onConnectionChange: (ok) => {
    netStatusEl.textContent = ok ? 'ONLINE' : 'OFFLINE';
    netStatusEl.style.color = ok ? '#00ff88' : '#ff6b81';
  },
  onPairCode: async ({ pairCode, mobileUrl }) => {
    document.getElementById('pc-pair-code').textContent = pairCode;
    document.getElementById('pc-mobile-url').textContent = mobileUrl;
    try {
      const dataUrl = await QRCode.toDataURL(mobileUrl, { width: 160, margin: 1 });
      document.getElementById('qr-img').src = dataUrl;
    } catch {}
  },
  onMobileStatus: (connected) => {
    const st = document.getElementById('pc-pair-state');
    st.textContent = connected ? '✅ Telefon Bağlandı!' : 'Telefon bekleniyor...';
    st.style.color = connected ? '#00ff88' : '#ffd54f';
    btnMobilePanel.classList.toggle('mobile-ok', connected);
    mobileBadge.textContent = connected ? 'BAĞLI' : 'MOBİL';
    if (connected) setTimeout(() => mobileModal.classList.add('hidden'), 800);
  },
  onMobileInput: (msg) => {
    mobileState.steer = msg.steer || 0;
    mobileState.throttle = msg.throttle || 0;
    mobileState.brake = msg.brake || 0;
    mobileState.activeUntil = performance.now() + 300;
    if (msg.drs && !raceLocked) car.triggerDRS();
    if (msg.camera) cycleCamera();
  },
  onRoomJoined: ({ room }) => {
    lobbyError.textContent = '';
    lobbySetup.classList.add('hidden');
    lobbyWaiting.classList.remove('hidden');
    renderWaitingRoom(room);
    syncRemoteCarsWithRoom(room);
  },
  onRoomUpdate: (room) => {
    renderWaitingRoom(room);
    syncRemoteCarsWithRoom(room);
  },
  onRoomError: (err) => {
    lobbyError.textContent = err;
  },
  onRaceCountdown: (room) => {
    syncRemoteCarsWithRoom(room);
    startF1Countdown(room);
  },
  onRedFlag: (msg) => {
    handleRedFlag(msg.reason, msg.by);
  },
  onRemoteState: (msg) => {
    const rc = remoteCars.get(msg.id);
    if (rc) rc.applyNetworkState(msg);
  },
});

// Lobby Actions
function applyIdentity() {
  myName = document.getElementById('inp-name').value.trim() || 'Pilot 1';
  myColor = document.getElementById('inp-color').value || '#dc142c';
  car.setLiveryColor(myColor);
}

document.getElementById('btn-solo').addEventListener('click', () => {
  applyIdentity();
  car.damageEnabled = document.getElementById('inp-damage').checked;
  net.leaveRoom();
  for (const rc of remoteCars.values()) rc.destroy();
  remoteCars.clear();
  lbPanel.classList.add('hidden');
  startF1Countdown(null);
});

document.getElementById('btn-create-room').addEventListener('click', () => {
  applyIdentity();
  const laps = Number(document.getElementById('inp-laps').value) || 3;
  const ghostMode = document.getElementById('inp-ghost').checked;
  const damageEnabled = document.getElementById('inp-damage').checked;
  car.damageEnabled = damageEnabled;
  net.createRoom({ name: myName, color: myColor, laps, ghostMode, damageEnabled });
});

document.getElementById('btn-join-room').addEventListener('click', () => {
  applyIdentity();
  const roomCode = document.getElementById('inp-room-code').value.trim();
  if (!roomCode) {
    lobbyError.textContent = 'Lütfen 5 haneli oda kodu girin.';
    return;
  }
  net.joinRoom({ roomCode, name: myName, color: myColor });
});

document.getElementById('wait-ghost').addEventListener('change', (e) => {
  net.toggleGhost(e.target.checked);
});

document.getElementById('wait-damage').addEventListener('change', (e) => {
  net.toggleDamage(e.target.checked);
});

document.getElementById('btn-redflag').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (net.room) net.triggerRedFlag('YARIŞ DİREKTÖRÜ', myName);
  else handleRedFlag('MANUEL', myName);
});

document.getElementById('btn-start-race').addEventListener('click', () => {
  net.startRace();
});

document.getElementById('btn-leave-room').addEventListener('click', () => {
  net.leaveRoom();
  for (const rc of remoteCars.values()) rc.destroy();
  remoteCars.clear();
  lobbyWaiting.classList.add('hidden');
  lobbySetup.classList.remove('hidden');
  lbPanel.classList.add('hidden');
});

// Keyboard Listeners
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  const code = e.code;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
    e.preventDefault();
  }
  if (code === 'KeyW' || code === 'ArrowUp') controls.forward = true;
  if (code === 'KeyS' || code === 'ArrowDown') controls.backward = true;
  if (code === 'KeyA' || code === 'ArrowLeft') controls.left = true;
  if (code === 'KeyD' || code === 'ArrowRight') controls.right = true;
  if (code === 'Space') controls.handbrake = true;

  if (code === 'KeyE' && !e.repeat && !raceLocked) car.triggerDRS();
  if (code === 'KeyF' && !e.repeat) {
    if (net.room) net.triggerRedFlag('YARIŞ DİREKTÖRÜ', myName);
    else handleRedFlag('MANUEL', myName);
  }
  if (code === 'KeyN' && !e.repeat) toggleDayNight();
  if (code === 'KeyC' && !e.repeat) cycleCamera();
  if (code === 'KeyR' && !e.repeat && !raceLocked) resetRaceCar(0);
});

window.addEventListener('keyup', (e) => {
  const code = e.code;
  if (code === 'KeyW' || code === 'ArrowUp') controls.forward = false;
  if (code === 'KeyS' || code === 'ArrowDown') controls.backward = false;
  if (code === 'KeyA' || code === 'ArrowLeft') controls.left = false;
  if (code === 'KeyD' || code === 'ArrowRight') controls.right = false;
  if (code === 'Space') controls.handbrake = false;
});

window.addEventListener('blur', () => {
  controls.forward = controls.backward = controls.left = controls.right = controls.handbrake = false;
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Lap Timing State
let currentLap = 1;
let lapStartTime = performance.now();
let bestLapMs = null;
let prevTrackT = 0;
let passedMidSector = false;

// Main Loop
let lastTime = performance.now();
let lastNetSend = 0;
let lastLbUpdate = 0;

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  // 1. Poll Gamepad + Mobile Gyro Inputs
  const gp = gamepadFFB.pollGamepad();
  const gpStatusEl = document.getElementById('gamepad-status');
  if (gpStatusEl) {
    gpStatusEl.textContent = gamepadFFB.connectedName ? gamepadFFB.connectedName.slice(0, 28) : 'Algılanmadı';
  }
  if (gp) {
    if (gp.drsTriggered && !raceLocked) car.triggerDRS();
    if (gp.camTriggered) cycleCamera();
  }

  const mobileActive = now < mobileState.activeUntil;
  const activeControls = raceLocked
    ? { forward: false, backward: false, left: false, right: false, handbrake: true, analogSteer: 0, analogThrottle: 0, analogBrake: 0 }
    : {
        forward: controls.forward,
        backward: controls.backward,
        left: controls.left,
        right: controls.right,
        handbrake: controls.handbrake || (gp ? gp.handbrake : false),
        analogSteer: mobileActive ? mobileState.steer : gp ? gp.steer : 0,
        analogThrottle: mobileActive ? mobileState.throttle : gp ? gp.throttle : 0,
        analogBrake: mobileActive ? mobileState.brake : gp ? gp.brake : 0,
      };

  // 2. Query surface & step physics
  const carPos = car.chassisBody.position;
  const trackInfo = track.getTrackInfoAt(carPos.x, carPos.z);

  let telemetry = {
    speedKmh: 0, gear: 'N', rpmRatio: 0.15, throttle: 0, brake: 0,
    steerAngle: 0, lateralG: 0, collisionIntensity: 0, drsActive: false, drsReady: true,
  };
  try {
    telemetry = car.update(dt, activeControls, trackInfo.surface);
    world.step(1 / 120, dt, 6);
  } catch (err) {
    console.error('Physics step error:', err);
  }

  // 3. Interpolate remote cars
  for (const rc of remoteCars.values()) {
    rc.update(dt);
  }

  // 4. Lap counting
  const t = trackInfo.t;
  if (t > 0.4 && t < 0.65) passedMidSector = true;
  if (passedMidSector && prevTrackT > 0.85 && t < 0.15) {
    const completedMs = now - lapStartTime;
    if (bestLapMs === null || completedMs < bestLapMs) bestLapMs = completedMs;
    currentLap += 1;
    if (net.room && currentLap > totalLaps) raceFinished = true;
    lapStartTime = now;
    passedMidSector = false;
  }
  prevTrackT = t;

  // 5. Compute & apply FFB (PC Gamepad + Mobile Haptic)
  const ffb = gamepadFFB.computeAndApplyFFB(dt, now, telemetry, trackInfo.surface, gp ? gp.pad : null);

  // 6. Network Sync (~35 Hz, or immediate on crash/surface change)
  if (now - lastNetSend > 28 || telemetry.collisionIntensity > 0.15) {
    lastNetSend = now;
    const p = car.carGroup.position;
    const q = car.carGroup.quaternion;
    net.sendPlayerState({
      x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +p.z.toFixed(3),
      qx: +q.x.toFixed(4), qy: +q.y.toFixed(4), qz: +q.z.toFixed(4), qw: +q.w.toFixed(4),
      speedKmh: Math.round(telemetry.speedKmh),
      steerAngle: +telemetry.steerAngle.toFixed(3),
      lap: currentLap,
      bestLapMs,
      progress: +t.toFixed(3),
      finished: raceFinished,
    });
    net.sendTelemetryFFB({
      speedKmh: Math.round(telemetry.speedKmh),
      gear: telemetry.gear,
      rpmRatio: +telemetry.rpmRatio.toFixed(2),
      damage: telemetry.damage,
      redFlag: redFlagActive,
      ...ffb,
    });
  }

  // 7. Leaderboard & Radar
  if (net.room && now - lastLbUpdate > 200) {
    lastLbUpdate = now;
    const entries = [
      { id: net.clientId, name: myName, color: myColor, lap: currentLap, progress: t, finished: raceFinished, isMe: true },
      ...Array.from(remoteCars.values()).map((rc) => ({
        id: rc.id, name: rc.name, color: rc.color, lap: rc.lap, progress: rc.progress, finished: rc.finished, isMe: false,
      })),
    ];
    updateLeaderboard(lbRows, entries, totalLaps);
  }
  radar.draw({ pos: car.carGroup.position, color: myColor }, remoteCars);

  // 8. Camera
  const mode = cameraModes[camModeIndex];
  const carQuat = car.carGroup.quaternion;
  const forwardVec = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuat).normalize();
  const upVec = new THREE.Vector3(0, 1, 0);

  const desiredPos = car.carGroup.position
    .clone()
    .addScaledVector(forwardVec, -mode.dist)
    .addScaledVector(upVec, mode.height);

  const desiredLook = car.carGroup.position
    .clone()
    .addScaledVector(forwardVec, mode.lookAhead)
    .addScaledVector(upVec, 0.8);

  if (mode.name === 'KOKPİT') {
    camPosSmooth.copy(desiredPos);
    camLookSmooth.copy(desiredLook);
  } else {
    camPosSmooth.lerp(desiredPos, 1 - Math.exp(-10 * dt));
    camLookSmooth.lerp(desiredLook, 1 - Math.exp(-14 * dt));
  }

  camera.position.copy(camPosSmooth);
  if (car.cameraShake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * car.cameraShake;
    camera.position.y += (Math.random() - 0.5) * car.cameraShake;
  }
  camera.lookAt(camLookSmooth);

  if (Number.isFinite(telemetry.speedKmh)) {
    const targetFov = 62 + Math.min(18, (telemetry.speedKmh / 300) * 18);
    if (Math.abs(targetFov - camera.fov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * 0.1;
      camera.updateProjectionMatrix();
    }
  }

  // 9. Update HUD
  hud.update({
    ...telemetry,
    surface: trackInfo.surface,
    lap: currentLap,
    lapTimeMs: now - lapStartTime,
    bestLapMs,
  });

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
