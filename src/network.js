export class NetworkManager {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.clientId = null;
    this.pairCode = null;
    this.mobileUrl = '';
    this.mobileConnected = false;
    this.room = null;
    this.connected = false;

    this.connect();
  }

  connect() {
    const port = location.port === '5173' ? '3000' : location.port;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.hostname}${port ? ':' + port : ''}`;

    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.connected = true;
      this.send({ type: 'register_pc' });
      this.handlers.onConnectionChange?.(true);
    };

    this.ws.onclose = () => {
      this.connected = false;
      this.mobileConnected = false;
      this.handlers.onConnectionChange?.(false);
      setTimeout(() => this.connect(), 1500);
    };

    this.ws.onerror = () => {};

    this.ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'welcome':
          this.clientId = msg.clientId;
          this.mobileUrl = msg.mobileUrl;
          this.handlers.onWelcome?.(msg);
          break;
        case 'pair_code':
          this.pairCode = msg.pairCode;
          this.mobileUrl = msg.mobileUrl;
          this.handlers.onPairCode?.(msg);
          break;
        case 'mobile_connected':
          this.mobileConnected = true;
          this.handlers.onMobileStatus?.(true);
          break;
        case 'mobile_disconnected':
          this.mobileConnected = false;
          this.handlers.onMobileStatus?.(false);
          break;
        case 'mobile_input':
          this.handlers.onMobileInput?.(msg);
          break;
        case 'room_joined':
          this.room = msg.room;
          this.handlers.onRoomJoined?.(msg);
          break;
        case 'room_update':
          this.room = msg.room;
          this.handlers.onRoomUpdate?.(msg.room);
          break;
        case 'room_error':
          this.handlers.onRoomError?.(msg.error);
          break;
        case 'race_countdown':
          this.room = msg.room;
          this.handlers.onRaceCountdown?.(msg.room);
          break;
        case 'red_flag':
          this.handlers.onRedFlag?.(msg);
          break;
        case 'remote_state':
          this.handlers.onRemoteState?.(msg);
          break;
      }
    };
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  createRoom({ name, color, laps, ghostMode, damageEnabled }) {
    this.send({ type: 'create_room', name, color, laps, ghostMode, damageEnabled });
  }

  joinRoom({ roomCode, name, color }) {
    this.send({ type: 'join_room', roomCode, name, color });
  }

  leaveRoom() {
    this.room = null;
    this.send({ type: 'leave_room' });
  }

  toggleGhost(ghostMode) {
    this.send({ type: 'toggle_ghost', ghostMode });
  }

  toggleDamage(damageEnabled) {
    this.send({ type: 'toggle_damage', damageEnabled });
  }

  triggerRedFlag(reason, by) {
    this.send({ type: 'red_flag', reason, by });
  }

  startRace() {
    this.send({ type: 'start_race' });
  }

  sendPlayerState(state) {
    if (!this.room) return;
    this.send({ type: 'player_state', ...state });
  }

  sendTelemetryFFB(data) {
    if (!this.mobileConnected) return;
    this.send({ type: 'telemetry_ffb', ...data });
  }
}
