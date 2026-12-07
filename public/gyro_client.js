(function () {
  let steer = 0, throttle = 0, brake = 0;
  let lastW = false, lastS = false, lastA = false, lastD = false;

  function fireKey(type, code, key) {
    window.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true }));
  }

  function setKey(code, key, active, prev) {
    if (active !== prev) fireKey(active ? 'keydown' : 'keyup', code, key);
    return active;
  }

  // PWM-style steering simulation for proportional analog feel over digital A/D keys
  let pwmTick = 0;
  setInterval(() => {
    pwmTick = (pwmTick + 1) % 5;
    const duty = Math.round(Math.abs(steer) * 5);
    const wantLeft = steer > 0.05 && pwmTick < duty;
    const wantRight = steer < -0.05 && pwmTick < duty;

    lastW = setKey('KeyW', 'w', throttle > 0.5, lastW);
    lastS = setKey('KeyS', 's', brake > 0.5, lastS);
    lastA = setKey('KeyA', 'a', wantLeft, lastA);
    lastD = setKey('KeyD', 'd', wantRight, lastD);
  }, 16);

  function connect() {
    const ws = new WebSocket('ws://localhost:8765');
    ws.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (typeof d.steer === 'number') steer = d.steer;
        if (typeof d.throttle === 'number') throttle = d.throttle;
        if (typeof d.brake === 'number') brake = d.brake;
      } catch (_) {}
    };
    ws.onclose = () => setTimeout(connect, 1500);
    ws.onerror = () => {};
  }

  connect();
})();
