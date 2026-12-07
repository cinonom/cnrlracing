export class GamepadAndFFB {
  constructor() {
    this.ffbIntensity = 0.8; // 0..1
    this.sensitivity = 1.0;  // 0.5..2.0
    this.deadzone = 0.06;    // 0..0.25

    this.lastRumbleTime = 0;
    this.kerbPhase = 0;
    this.prevGear = 'N';
    this.gearKickTimer = 0;
    this.crashTimer = 0;
    this.crashStrength = 0;
    this.prevDrsBtn = false;
    this.prevCamBtn = false;
    this.connectedName = null;
  }

  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let activePad = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) {
        activePad = pads[i];
        break;
      }
    }

    if (!activePad) {
      this.connectedName = null;
      return null;
    }

    this.connectedName = activePad.id;

    // Raw steering axis (usually axis 0)
    const rawSteer = activePad.axes[0] || 0;
    let steer = 0;
    if (Math.abs(rawSteer) > this.deadzone) {
      const sign = rawSteer > 0 ? 1 : -1;
      const norm = (Math.abs(rawSteer) - this.deadzone) / (1 - this.deadzone);
      // Slight non-linear curve + sensitivity; invert so left (-1 axis) -> +1 steer
      steer = -sign * Math.min(1, Math.pow(norm, 1.15) * this.sensitivity);
    }

    // Throttle: RT (button 7) or axis 2/5
    const throttle = activePad.buttons[7]?.value ?? 0;
    // Brake: LT (button 6)
    const brake = activePad.buttons[6]?.value ?? 0;

    // Edge-triggered DRS (Button 0 / A / X) & Camera (Button 3 / Y)
    const drsNow = !!(activePad.buttons[0]?.pressed || activePad.buttons[2]?.pressed);
    const camNow = !!(activePad.buttons[3]?.pressed || activePad.buttons[1]?.pressed);
    const drsTriggered = drsNow && !this.prevDrsBtn;
    const camTriggered = camNow && !this.prevCamBtn;
    this.prevDrsBtn = drsNow;
    this.prevCamBtn = camNow;

    return {
      pad: activePad,
      steer,
      throttle,
      brake,
      handbrake: !!(activePad.buttons[4]?.pressed || activePad.buttons[5]?.pressed),
      drsTriggered,
      camTriggered,
    };
  }

  computeAndApplyFFB(dt, now, telemetry, surface, pad) {
    if (telemetry.gear !== this.prevGear && telemetry.gear !== 'N') {
      this.gearKickTimer = 0.07;
      this.prevGear = telemetry.gear;
    }
    if (this.gearKickTimer > 0) {
      this.gearKickTimer = Math.max(0, this.gearKickTimer - dt);
    }
    if (this.crashTimer > 0) {
      this.crashTimer = Math.max(0, this.crashTimer - dt);
    }
    if (telemetry.collisionIntensity > 0.08) {
      this.crashTimer = 0.35;
      this.crashStrength = Math.max(this.crashStrength, Math.min(1, 0.55 + telemetry.collisionIntensity * 0.65));
    } else if (this.crashTimer <= 0) {
      this.crashStrength = 0;
    }

    let weak = 0;
    let strong = 0;
    let pulse = 0;

    const speed = telemetry.speedKmh || 0;

    // 1. Surface & speed-based road rumble
    if (surface === 'asphalt' && speed > 40) {
      const roadFactor = Math.min(1, (speed - 40) / 260);
      weak = Math.max(weak, 0.09 + roadFactor * 0.22);
      strong = Math.max(strong, roadFactor * 0.08);
      pulse = 6;
    } else if (surface === 'kerb' && speed > 10) {
      this.kerbPhase += dt * 52;
      const wave = Math.sin(this.kerbPhase) > 0 ? 1 : 0.25;
      weak = Math.max(weak, 0.72 * wave);
      strong = Math.max(strong, 0.42 * wave);
      pulse = 1;
    } else if (surface === 'grass' && speed > 6) {
      this.kerbPhase += dt * 24;
      const uneven = 0.65 + 0.35 * Math.sin(this.kerbPhase) * Math.cos(this.kerbPhase * 0.63);
      weak = Math.max(weak, 0.65 * uneven);
      strong = Math.max(strong, 0.92 * uneven);
      pulse = 2;
    }

    // 2. High-G cornering load
    if (telemetry.lateralG > 0.8 && speed > 60) {
      const gLoad = Math.min(0.45, (telemetry.lateralG - 0.8) * 0.22);
      weak = Math.max(weak, gLoad);
    }

    // 3. Brake lockup vibration
    if (telemetry.brake > 0.7 && speed > 85) {
      weak = Math.max(weak, 0.55);
      if (pulse === 0) pulse = 5;
    }

    // 4. Gear shift kick
    if (this.gearKickTimer > 0) {
      strong = Math.max(strong, 0.5);
      if (pulse === 0) pulse = 3;
    }

    // 5. Heavy Collision impact (highest priority, sustained shockwave)
    if (this.crashTimer > 0 && this.crashStrength > 0.05) {
      const decay = Math.min(1, this.crashTimer / 0.25);
      const imp = Math.min(1, this.crashStrength * decay);
      strong = Math.max(strong, imp);
      weak = Math.max(weak, imp * 0.95);
      pulse = 4;
    }

    weak = Math.min(1, weak * this.ffbIntensity);
    strong = Math.min(1, strong * this.ffbIntensity);

    // Apply to PC Gamepad vibrationActuator (throttled to ~25Hz)
    if (pad && pad.vibrationActuator && now - this.lastRumbleTime > 40) {
      this.lastRumbleTime = now;
      if (weak > 0.02 || strong > 0.02) {
        pad.vibrationActuator
          .playEffect('dual-rumble', {
            startDelay: 0,
            duration: 65,
            weakMagnitude: weak,
            strongMagnitude: strong,
          })
          .catch(() => {});
      }
    }

    return { weak: +weak.toFixed(2), strong: +strong.toFixed(2), pulse };
  }
}
