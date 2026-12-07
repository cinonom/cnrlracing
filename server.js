const express = require('express');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const selfsigned = require('selfsigned');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;
// Cloud Run otomatik olarak K_SERVICE ortam değişkeni atar
const IS_CLOUD = !!process.env.K_SERVICE || process.env.NODE_ENV === 'production';

function getLocalIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

const LOCAL_IP = getLocalIp();
const app = express();
app.set('trust proxy', true);

const server = http.createServer(app);
const wss = new WebSocketServer({ server });
let httpsServer = null;
let wssHttps = null;

function getBaseUrl(req) {
  if (IS_CLOUD && req) {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    return `${proto}://${req.get('host')}`;
  }
  return `https://${LOCAL_IP}:${HTTPS_PORT}`;
}

// Serve built Vite app and mobile controller
app.use(express.static(path.join(__dirname, 'dist')));

app.get('/mobile', (req, res) => {
  res.sendFile(path.join(__dirname, 'mobile.html'));
});

app.get('/api/info', (req, res) => {
  const baseUrl = getBaseUrl(req);
  res.json({
    ip: IS_CLOUD ? req.get('host') : LOCAL_IP,
    port: PORT,
    httpsPort: IS_CLOUD ? 443 : HTTPS_PORT,
    mobileUrl: `${baseUrl}/mobile`,
  });
});

// State stores
const pcByPairCode = new Map();
const rooms = new Map();
let nextClientId = 1;

function makeCode(len, charset) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += charset[Math.floor(Math.random() * charset.length)];
  }
  return out;
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastRoom(room, obj, excludeWs = null) {
  const msg = JSON.stringify(obj);
  for (const p of room.players.values()) {
    if (p.ws !== excludeWs && p.ws.readyState === 1) {
      p.ws.send(msg);
    }
  }
}

function serializeRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    laps: room.laps,
    ghostMode: room.ghostMode,
    damageEnabled: room.damageEnabled,
    started: room.started,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      gridIndex: p.gridIndex,
    })),
  };
}

function handleWsConnection(ws, req) {
  ws.clientId = `P${nextClientId++}`;
  ws.pairCode = null;
  ws.pairedMobile = null;
  ws.pairedPc = null;
  ws.roomCode = null;

  const host = req?.headers?.host;
  const baseUrl = IS_CLOUD && host ? `https://${host}` : `https://${LOCAL_IP}:${HTTPS_PORT}`;
  ws.baseUrl = baseUrl;

  send(ws, {
    type: 'welcome',
    clientId: ws.clientId,
    ip: IS_CLOUD ? host : LOCAL_IP,
    port: PORT,
    httpsPort: IS_CLOUD ? 443 : HTTPS_PORT,
    mobileUrl: `${baseUrl}/mobile`,
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'register_pc': {
        if (ws.pairCode) pcByPairCode.delete(ws.pairCode);
        let code = makeCode(4, '0123456789');
        while (pcByPairCode.has(code)) code = makeCode(4, '0123456789');
        ws.pairCode = code;
        pcByPairCode.set(code, ws);
        send(ws, {
          type: 'pair_code',
          pairCode: code,
          mobileUrl: `${ws.baseUrl}/mobile?code=${code}`,
        });
        break;
      }

      case 'pair_mobile': {
        const code = String(msg.pairCode || '').trim();
        const pcWs = pcByPairCode.get(code);
        if (!pcWs || pcWs.readyState !== 1) {
          send(ws, { type: 'pair_error', error: 'Geçersiz eşleştirme kodu' });
          return;
        }
        ws.pairedPc = pcWs;
        pcWs.pairedMobile = ws;
        send(ws, { type: 'pair_success', pairCode: code });
        send(pcWs, { type: 'mobile_connected', pairCode: code });
        break;
      }

      case 'mobile_input': {
        if (ws.pairedPc && ws.pairedPc.readyState === 1) {
          send(ws.pairedPc, {
            type: 'mobile_input',
            steer: msg.steer || 0,
            throttle: msg.throttle || 0,
            brake: msg.brake || 0,
            drs: !!msg.drs,
            camera: !!msg.camera,
          });
        }
        break;
      }

      case 'telemetry_ffb': {
        if (ws.pairedMobile && ws.pairedMobile.readyState === 1) {
          send(ws.pairedMobile, {
            type: 'telemetry_ffb',
            speedKmh: msg.speedKmh || 0,
            gear: msg.gear || 'N',
            rpmRatio: msg.rpmRatio || 0,
            damage: msg.damage || 0,
            redFlag: !!msg.redFlag,
            weak: msg.weak || 0,
            strong: msg.strong || 0,
            pulse: msg.pulse || 0,
          });
        }
        break;
      }

      case 'create_room': {
        leaveCurrentRoom(ws);
        let code = makeCode(5, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
        while (rooms.has(code)) code = makeCode(5, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');

        const room = {
          code,
          hostId: ws.clientId,
          laps: Math.max(1, Math.min(20, Number(msg.laps) || 3)),
          ghostMode: !!msg.ghostMode,
          damageEnabled: msg.damageEnabled !== false,
          started: false,
          players: new Map(),
        };
        room.players.set(ws.clientId, {
          id: ws.clientId,
          ws,
          name: (msg.name || 'Sürücü').slice(0, 16),
          color: msg.color || '#dc142c',
          gridIndex: 0,
        });
        rooms.set(code, room);
        ws.roomCode = code;
        send(ws, { type: 'room_joined', playerId: ws.clientId, room: serializeRoom(room) });
        break;
      }

      case 'join_room': {
        const code = String(msg.roomCode || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'room_error', error: 'Oda bulunamadı!' });
          return;
        }
        if (room.players.size >= 10) {
          send(ws, { type: 'room_error', error: 'Oda dolu (maks. 10 oyuncu).' });
          return;
        }
        leaveCurrentRoom(ws);
        const gridIndex = room.players.size;
        room.players.set(ws.clientId, {
          id: ws.clientId,
          ws,
          name: (msg.name || 'Sürücü').slice(0, 16),
          color: msg.color || '#00e5ff',
          gridIndex,
        });
        ws.roomCode = code;
        send(ws, { type: 'room_joined', playerId: ws.clientId, room: serializeRoom(room) });
        broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) }, ws);
        break;
      }

      case 'leave_room': {
        leaveCurrentRoom(ws);
        break;
      }

      case 'toggle_ghost': {
        const room = rooms.get(ws.roomCode);
        if (room && room.hostId === ws.clientId) {
          room.ghostMode = !!msg.ghostMode;
          broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        }
        break;
      }

      case 'toggle_damage': {
        const room = rooms.get(ws.roomCode);
        if (room && room.hostId === ws.clientId) {
          room.damageEnabled = !!msg.damageEnabled;
          broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        }
        break;
      }

      case 'red_flag': {
        const room = rooms.get(ws.roomCode);
        if (room) {
          broadcastRoom(room, {
            type: 'red_flag',
            reason: msg.reason || 'AĞIR KAZA',
            by: msg.by || 'Yarış Kontrol',
          });
        }
        break;
      }

      case 'start_race': {
        const room = rooms.get(ws.roomCode);
        if (room && room.hostId === ws.clientId && !room.started) {
          room.started = true;
          broadcastRoom(room, { type: 'race_countdown', room: serializeRoom(room) });
        }
        break;
      }

      case 'player_state': {
        const room = rooms.get(ws.roomCode);
        if (!room) return;
        broadcastRoom(
          room,
          {
            type: 'remote_state',
            id: ws.clientId,
            x: msg.x,
            y: msg.y,
            z: msg.z,
            qx: msg.qx,
            qy: msg.qy,
            qz: msg.qz,
            qw: msg.qw,
            speedKmh: msg.speedKmh,
            steerAngle: msg.steerAngle,
            lap: msg.lap,
            bestLapMs: msg.bestLapMs,
            progress: msg.progress,
            finished: !!msg.finished,
          },
          ws
        );
        break;
      }
    }
  });

  ws.on('close', () => {
    if (ws.pairCode) pcByPairCode.delete(ws.pairCode);
    if (ws.pairedMobile) send(ws.pairedMobile, { type: 'pc_disconnected' });
    if (ws.pairedPc) {
      ws.pairedPc.pairedMobile = null;
      send(ws.pairedPc, { type: 'mobile_disconnected' });
    }
    leaveCurrentRoom(ws);
  });
}

function leaveCurrentRoom(ws) {
  if (!ws.roomCode) return;
  const room = rooms.get(ws.roomCode);
  ws.roomCode = null;
  if (!room) return;
  room.players.delete(ws.clientId);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === ws.clientId) {
    room.hostId = room.players.keys().next().value;
  }
  broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
}

wss.on('connection', handleWsConnection);

async function startServers() {
  if (IS_CLOUD) {
    // Cloud Run kendi SSL sertifikasını sağladığı için tek port yeterlidir
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`APEX F1 Cloud Server running on port ${PORT}`);
    });
    return;
  }

  // Lokal ağ için self-signed HTTPS
  const pems = await selfsigned.generate(
    [{ name: 'commonName', value: LOCAL_IP }],
    {
      days: 365,
      keySize: 2048,
      algorithm: 'sha256',
      extensions: [
        {
          name: 'subjectAltName',
          altNames: [
            { type: 7, ip: LOCAL_IP },
            { type: 7, ip: '127.0.0.1' },
            { type: 2, value: 'localhost' },
          ],
        },
      ],
    }
  );

  httpsServer = https.createServer({ key: pems.private, cert: pems.cert }, app);
  wssHttps = new WebSocketServer({ server: httpsServer });
  wssHttps.on('connection', handleWsConnection);

  server.listen(PORT, '0.0.0.0', () => {
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`\n================================================`);
      console.log(`  APEX F1 MULTIPLAYER & GYRO SERVER`);
      console.log(`  PC Oyun        : http://localhost:${PORT}`);
      console.log(`  Mobil (HTTPS)  : https://${LOCAL_IP}:${HTTPS_PORT}/mobile`);
      console.log(`================================================\n`);
    });
  });
}

startServers();