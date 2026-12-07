export class F1Hud {
  constructor() {
    this.speedEl = document.getElementById('hud-speed');
    this.gearEl = document.getElementById('hud-gear');
    this.lapEl = document.getElementById('hud-lap');
    this.lapTimeEl = document.getElementById('hud-laptime');
    this.bestLapEl = document.getElementById('hud-bestlap');
    this.surfaceEl = document.getElementById('hud-surface');
    this.drsEl = document.getElementById('hud-drs');
    this.throttleEl = document.getElementById('hud-throttle');
    this.brakeEl = document.getElementById('hud-brake');
    this.damageEl = document.getElementById('hud-damage');
    this.rpmLeds = Array.from(document.querySelectorAll('#hud-rpm-bar .rpm-led'));
  }

  formatTime(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '--:--.---';
    const totalMs = Math.floor(ms);
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const millis = totalMs % 1000;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
  }

  update({ speedKmh, gear, rpmRatio, throttle, brake, surface, lap, lapTimeMs, bestLapMs, drsActive, drsReady, damage }) {
    this.speedEl.textContent = Math.round(Math.abs(speedKmh));
    this.gearEl.textContent = gear;
    this.lapEl.textContent = lap;
    this.lapTimeEl.textContent = this.formatTime(lapTimeMs);
    this.bestLapEl.textContent = bestLapMs !== null ? this.formatTime(bestLapMs) : '--:--.---';

    if (this.damageEl) {
      this.damageEl.style.width = `${Math.min(100, Math.max(0, damage || 0))}%`;
    }

    if (this.drsEl) {
      this.drsEl.className = 'drs-badge' + (drsActive ? ' active' : drsReady ? ' ready' : '');
      this.drsEl.textContent = drsActive ? 'DRS ON' : 'DRS';
    }

    this.throttleEl.style.width = `${Math.min(100, Math.max(0, throttle * 100))}%`;
    this.brakeEl.style.width = `${Math.min(100, Math.max(0, brake * 100))}%`;

    // Surface badge
    this.surfaceEl.classList.remove('kerb', 'grass');
    if (surface === 'kerb') {
      this.surfaceEl.textContent = 'KERB // BORDÜR';
      this.surfaceEl.classList.add('kerb');
    } else if (surface === 'grass') {
      this.surfaceEl.textContent = 'OFF-TRACK // ÇİM';
      this.surfaceEl.classList.add('grass');
    } else {
      this.surfaceEl.textContent = 'PİST // ASFALT';
    }

    // RPM LEDs (15 LEDs: 0-5 green, 6-10 red, 11-14 blue)
    const activeCount = Math.round(Math.min(1, Math.max(0, rpmRatio)) * this.rpmLeds.length);
    for (let i = 0; i < this.rpmLeds.length; i++) {
      const led = this.rpmLeds[i];
      led.className = 'rpm-led';
      if (i < activeCount) {
        if (i < 5) led.classList.add('active-green');
        else if (i < 10) led.classList.add('active-red');
        else led.classList.add('active-blue');
      }
    }
  }
}
