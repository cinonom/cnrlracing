import * as THREE from 'three';
import * as CANNON from 'cannon-es';

export class F1Car {
  constructor(scene, world, startTransform) {
    this.scene = scene;
    this.world = world;
    this.startTransform = startTransform;

    this.wheelMeshes = [];
    this.brakeLightMat = null;
    this.headLights = [];
    this.liveryMat = null;
    this.drsFlapMesh = null;
    this.frontWingGroup = new THREE.Group();
    this.rearWingGroup = new THREE.Group();
    this.noseGroup = new THREE.Group();
    this.debris = [];

    this.damageEnabled = true;
    this.damage = 0;
    this.onTotaled = null;

    this.currentGear = 'N';
    this.autoGearNum = 1;
    this.shiftCooldown = 0;
    this.rpmRatio = 0.15;
    this.cameraShake = 0;
    this.rumbleTime = 0;
    this.wheelSteerAngle = 0;
    this.smoothSteerDir = 0;
    this.lateralG = 0;
    this.collisionIntensity = 0;
    this.drsActive = false;
    this.drsTimer = 0;
    this.drsCooldown = 0;
    this.prevVel = new THREE.Vector3();

    this.createPhysicsVehicle();
    this.createVisualModel();
    this.reset();
  }

  createPhysicsVehicle() {
    // Low-slung F1 chassis box (group 4 = car chassis, collides with ground 1 & barriers 2)
    const chassisShape = new CANNON.Box(new CANNON.Vec3(0.9, 0.28, 2.25));
    this.chassisBody = new CANNON.Body({
      mass: 798,
      linearDamping: 0.03,
      angularDamping: 0.42,
      collisionFilterGroup: 4,
      collisionFilterMask: 1 | 2,
    });
    // Offset center of mass slightly higher above ground so chassis doesn't bottom out at high speed
    this.chassisBody.addShape(chassisShape, new CANNON.Vec3(0, 0.24, 0));
    this.chassisBody.addEventListener('collide', (e) => {
      const impact = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (impact > 2.5) {
        this.collisionIntensity = Math.min(1, impact / 22);
      }
      if (this.damageEnabled && impact > 5.5 && this.damage < 100) {
        const prevDmg = this.damage;
        this.damage = Math.min(100, this.damage + impact * 2.4);
        this.spawnDebris();
        this.applyDamageVisuals();
        if (prevDmg < 100 && this.damage >= 100 && this.onTotaled) {
          this.onTotaled();
        }
      }
    });
    this.world.addBody(this.chassisBody);

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelOptions = {
      radius: 0.37,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      suspensionStiffness: 62,
      suspensionRestLength: 0.36,
      frictionSlip: 5.8,
      dampingRelaxation: 4.8,
      dampingCompression: 6.2,
      maxSuspensionForce: 130000,
      rollInfluence: 0.015,
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      chassisConnectionPointLocal: new CANNON.Vec3(),
      maxSuspensionTravel: 0.22,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    };

    const frontZ = 1.65;
    const rearZ = -1.55;
    const frontX = 0.98;
    const rearX = 1.02;
    const connY = 0.12;

    // 0: Front Left (+X, +Z)
    wheelOptions.radius = 0.36;
    wheelOptions.chassisConnectionPointLocal.set(frontX, connY, frontZ);
    this.vehicle.addWheel({ ...wheelOptions });

    // 1: Front Right (-X, +Z)
    wheelOptions.chassisConnectionPointLocal.set(-frontX, connY, frontZ);
    this.vehicle.addWheel({ ...wheelOptions });

    // 2: Rear Left (+X, -Z)
    wheelOptions.radius = 0.38;
    wheelOptions.chassisConnectionPointLocal.set(rearX, connY, rearZ);
    this.vehicle.addWheel({ ...wheelOptions });

    // 3: Rear Right (-X, -Z)
    wheelOptions.chassisConnectionPointLocal.set(-rearX, connY, rearZ);
    this.vehicle.addWheel({ ...wheelOptions });

    this.vehicle.addToWorld(this.world);
  }

  createVisualModel() {
    this.carGroup = new THREE.Group();

    const redMat = new THREE.MeshPhysicalMaterial({
      color: 0xdc142c,
      metalness: 0.6,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    this.liveryMat = redMat;
    const carbonMat = new THREE.MeshPhysicalMaterial({
      color: 0x161920,
      metalness: 0.35,
      roughness: 0.45,
      clearcoat: 0.4,
      clearcoatRoughness: 0.25,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00e5ff,
      emissiveIntensity: 0.35,
      metalness: 0.4,
      roughness: 0.25,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xb0b8c4,
      metalness: 0.85,
      roughness: 0.25,
    });

    // Underfloor / Diffuser + Venturi Tunnels
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.05, 4.2), carbonMat);
    floor.position.set(0, -0.05, -0.05);
    floor.castShadow = true;
    this.carGroup.add(floor);

    // Main Monocoque / Chassis Body (sleek sculpted tub)
    const tub = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.34, 2.3), redMat);
    tub.position.set(0, 0.16, 0.25);
    tub.castShadow = true;
    this.carGroup.add(tub);

    // Tapered Aerodynamic Nose Cone (sculpted frustum)
    const noseGeo = new THREE.CylinderGeometry(0.14, 0.34, 1.85, 10);
    noseGeo.rotateX(Math.PI / 2);
    noseGeo.scale(1.0, 0.52, 1.0);
    const nose = new THREE.Mesh(noseGeo, redMat);
    nose.position.set(0, 0.12, 1.95);
    nose.rotation.x = 0.06;
    nose.castShadow = true;
    this.noseGroup.add(nose);

    const noseTip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.32), carbonMat);
    noseTip.position.set(0, 0.04, 2.75);
    noseTip.castShadow = true;
    this.noseGroup.add(noseTip);
    this.carGroup.add(this.noseGroup);

    // Multi-element Front Wing
    const fwMain = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.04, 0.44), carbonMat);
    fwMain.position.set(0, -0.01, 2.62);
    fwMain.castShadow = true;
    this.frontWingGroup.add(fwMain);

    const fwFlap1 = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.035, 0.22), redMat);
    fwFlap1.position.set(0, 0.045, 2.46);
    fwFlap1.rotation.x = -0.22;
    fwFlap1.castShadow = true;
    this.frontWingGroup.add(fwFlap1);

    const fwFlap2 = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.03, 0.16), accentMat);
    fwFlap2.position.set(0, 0.085, 2.35);
    fwFlap2.rotation.x = -0.32;
    this.frontWingGroup.add(fwFlap2);

    for (const side of [-1, 1]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.6), redMat);
      endplate.position.set(side * 1.07, 0.1, 2.55);
      endplate.castShadow = true;
      this.frontWingGroup.add(endplate);
    }
    this.carGroup.add(this.frontWingGroup);

    // Sculpted Sidepods + Mirrors
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.75, 10), redMat);
      pod.rotation.x = Math.PI / 2;
      pod.scale.set(1.3, 1.0, 0.78);
      pod.position.set(side * 0.54, 0.14, -0.18);
      pod.castShadow = true;
      this.carGroup.add(pod);

      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.12), carbonMat);
      intake.position.set(side * 0.54, 0.16, 0.68);
      this.carGroup.add(intake);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.035, 1.45), accentMat);
      stripe.position.set(side * 0.54, 0.29, -0.18);
      this.carGroup.add(stripe);

      // Wing Mirror
      const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.04), carbonMat);
      mirrorArm.position.set(side * 0.44, 0.36, 0.48);
      const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.09), redMat);
      mirrorHead.position.set(side * 0.55, 0.38, 0.48);
      this.carGroup.add(mirrorArm, mirrorHead);
    }

    // Engine Cover, Airbox & Broadcast T-Cam
    const engineCover = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.32, 1.7, 10), redMat);
    engineCover.rotation.x = Math.PI / 2;
    engineCover.scale.set(0.9, 1.0, 1.05);
    engineCover.position.set(0, 0.28, -1.05);
    engineCover.castShadow = true;
    this.carGroup.add(engineCover);

    const airbox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.45), carbonMat);
    airbox.position.set(0, 0.52, -0.45);
    airbox.castShadow = true;
    this.carGroup.add(airbox);

    const tCam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.08), carbonMat);
    tCam.position.set(0, 0.68, -0.42);
    this.carGroup.add(tCam);

    const sharkFin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 1.15), carbonMat);
    sharkFin.position.set(0, 0.54, -1.25);
    sharkFin.castShadow = true;
    this.carGroup.add(sharkFin);

    // Exhaust Pipe
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.35, 12), metalMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(0, 0.22, -2.15);
    this.carGroup.add(exhaust);

    // Cockpit & Driver Helmet
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0xf4f7fa, metalness: 0.4, roughness: 0.15 })
    );
    helmet.position.set(0, 0.42, 0.05);
    helmet.castShadow = true;
    this.carGroup.add(helmet);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.07, 0.14),
      accentMat
    );
    visor.position.set(0, 0.43, 0.15);
    this.carGroup.add(visor);

    // Halo Protection
    const haloRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.032, 8, 20, Math.PI * 1.15),
      carbonMat
    );
    haloRing.rotation.x = Math.PI / 2;
    haloRing.rotation.z = -Math.PI * 0.075;
    haloRing.position.set(0, 0.5, 0.18);
    haloRing.castShadow = true;
    this.carGroup.add(haloRing);

    const haloPylon = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.2, 0.06), carbonMat);
    haloPylon.position.set(0, 0.41, 0.46);
    haloPylon.rotation.x = -0.35;
    this.carGroup.add(haloPylon);

    // Rear Wing
    const rwPylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.24), carbonMat);
    rwPylon.position.set(0, 0.48, -2.1);
    this.rearWingGroup.add(rwPylon);

    const rwMain = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.36), carbonMat);
    rwMain.position.set(0, 0.72, -2.15);
    rwMain.castShadow = true;
    this.rearWingGroup.add(rwMain);

    const rwDrs = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.04, 0.2), redMat);
    rwDrs.position.set(0, 0.84, -2.28);
    rwDrs.rotation.x = 0.35;
    rwDrs.castShadow = true;
    this.drsFlapMesh = rwDrs;
    this.rearWingGroup.add(rwDrs);

    for (const side of [-1, 1]) {
      const rwEnd = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 0.52), redMat);
      rwEnd.position.set(side * 0.7, 0.65, -2.18);
      rwEnd.castShadow = true;
      this.rearWingGroup.add(rwEnd);
    }
    this.carGroup.add(this.rearWingGroup);

    // Rear Rain / Brake Light
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0xff1e42,
      emissive: 0xff1e42,
      emissiveIntensity: 1.2,
    });
    const brakeLight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.08), this.brakeLightMat);
    brakeLight.position.set(0, 0.22, -2.28);
    this.carGroup.add(brakeLight);

    // Night Headlights (mounted on nose)
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight(0xdff4ff, 65, 95, Math.PI / 5.5, 0.45, 1.4);
      spot.position.set(side * 0.32, 0.22, 2.3);
      const target = new THREE.Object3D();
      target.position.set(side * 0.32, 0, 22);
      this.carGroup.add(target);
      spot.target = target;
      this.carGroup.add(spot);
      this.headLights.push(spot);
    }

    // Suspension Wishbones
    const armMat = carbonMat;
    const armPositions = [
      { x: 0.62, y: 0.1, z: 1.65 },
      { x: -0.62, y: 0.1, z: 1.65 },
      { x: 0.62, y: 0.1, z: -1.55 },
      { x: -0.62, y: 0.1, z: -1.55 },
    ];
    for (const ap of armPositions) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 0.14), armMat);
      arm.position.set(ap.x, ap.y, ap.z);
      this.carGroup.add(arm);
    }

    this.scene.add(this.carGroup);

    // Build 4 Wheel Meshes
    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      const radius = isRear ? 0.38 : 0.36;
      const width = isRear ? 0.44 : 0.34;
      const wheelGroup = new THREE.Group();

      const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
      tireGeo.rotateZ(Math.PI / 2);
      const tireMat = new THREE.MeshStandardMaterial({
        color: 0x181a1f,
        roughness: 0.85,
        metalness: 0.1,
      });
      const tireMesh = new THREE.Mesh(tireGeo, tireMat);
      tireMesh.castShadow = true;
      wheelGroup.add(tireMesh);

      // Rim
      const rimGeo = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.01, 14);
      rimGeo.rotateZ(Math.PI / 2);
      const rimMesh = new THREE.Mesh(rimGeo, metalMat);
      wheelGroup.add(rimMesh);

      // Red Pirelli-style sidewall ring
      const ringGeo = new THREE.TorusGeometry(radius * 0.74, 0.018, 6, 24);
      ringGeo.rotateY(Math.PI / 2);
      const ringMat = new THREE.MeshStandardMaterial({ color: 0xe6192e, roughness: 0.4 });
      const outerRing = new THREE.Mesh(ringGeo, ringMat);
      outerRing.position.x = (i % 2 === 0 ? 1 : -1) * (width * 0.5 + 0.005);
      wheelGroup.add(outerRing);

      this.scene.add(wheelGroup);
      this.wheelMeshes.push(wheelGroup);
    }
  }

  setLiveryColor(hex) {
    if (this.liveryMat && hex) {
      this.liveryMat.color.set(hex);
    }
  }

  triggerDRS() {
    if (!this.drsActive && this.drsCooldown <= 0) {
      this.drsActive = true;
      this.drsTimer = 2.6;
      this.drsCooldown = 5.5;
    }
  }

  setNightMode(isNight) {
    for (const light of this.headLights) {
      light.visible = isNight;
    }
  }

  repairDamage() {
    this.damage = 0;
    this.frontWingGroup.visible = true;
    this.frontWingGroup.rotation.set(0, 0, 0);
    this.rearWingGroup.visible = true;
    this.rearWingGroup.rotation.set(0, 0, 0);
    this.noseGroup.scale.set(1, 1, 1);
  }

  applyDamageVisuals() {
    if (this.damage >= 30 && this.damage < 55) {
      this.frontWingGroup.rotation.set(0.1, 0, 0.14);
    }
    if (this.damage >= 55) {
      this.frontWingGroup.visible = false;
      this.noseGroup.scale.set(1, 0.9, 0.85);
    }
    if (this.damage >= 75 && this.damage < 100) {
      this.rearWingGroup.rotation.set(-0.12, 0, -0.18);
    }
    if (this.damage >= 100) {
      this.rearWingGroup.visible = false;
    }
  }

  spawnDebris() {
    const origin = this.carGroup.position.clone().add(new THREE.Vector3(0, 0.4, 0));
    for (let i = 0; i < 8; i++) {
      const piece = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.06, 0.22),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffaa00 : 0x181a20 })
      );
      piece.position.copy(origin);
      this.scene.add(piece);
      this.debris.push({
        mesh: piece,
        vel: new THREE.Vector3((Math.random() - 0.5) * 14, 4 + Math.random() * 6, (Math.random() - 0.5) * 14),
        life: 1.4,
      });
    }
  }

  reset(gridIndex = 0) {
    const { position, yaw } = this.startTransform;
    // Staggered F1 starting grid (2x5) behind start line
    const row = Math.floor(gridIndex / 2);
    const col = gridIndex % 2 === 0 ? -1 : 1;
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const spawnPos = position
      .clone()
      .addScaledVector(forward, -(row * 7.5 + (gridIndex > 0 ? 3 : 0)))
      .addScaledVector(right, col * (gridIndex === 0 ? 0 : 2.6));

    this.chassisBody.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
    this.chassisBody.velocity.set(0, 0, 0);
    this.chassisBody.angularVelocity.set(0, 0, 0);
    this.chassisBody.quaternion.setFromEuler(0, yaw, 0);
    this.cameraShake = 0;
    this.collisionIntensity = 0;
    this.repairDamage();
  }

  getSpeedKmh() {
    const v = this.chassisBody.velocity;
    const speedMs = Math.sqrt(v.x * v.x + v.z * v.z);
    return speedMs * 3.6;
  }

  getForwardSpeedMs() {
    const forward = new CANNON.Vec3(0, 0, 1);
    const worldForward = this.chassisBody.quaternion.vmult(forward);
    return this.chassisBody.velocity.dot(worldForward);
  }

  update(dt, controls, surface) {
    // Update flying crash debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 18 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += 8 * dt;
      d.mesh.rotation.z += 6 * dt;
      if (d.life <= 0 || d.mesh.position.y < 0) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }

    // NaN safety guard (recovers in-place without teleporting off-track car back to start)
    const pos = this.chassisBody.position;
    const vel = this.chassisBody.velocity;
    const ang = this.chassisBody.angularVelocity;
    if (
      !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z) ||
      !Number.isFinite(vel.x) || !Number.isFinite(vel.y) || !Number.isFinite(vel.z)
    ) {
      pos.set(0, 1.0, 0);
      vel.set(0, 0, 0);
      ang.set(0, 0, 0);
    }

    // Clamp max velocity (95 m/s ~ 342 km/h) and angular velocity to keep solver stable
    const vSq = vel.x * vel.x + vel.y * vel.y + vel.z * vel.z;
    if (vSq > 95 * 95) {
      const scale = 95 / Math.sqrt(vSq);
      vel.scale(scale, vel);
    }
    const aSq = ang.x * ang.x + ang.y * ang.y + ang.z * ang.z;
    if (aSq > 64) {
      const scale = 8 / Math.sqrt(aSq);
      ang.scale(scale, ang);
    }

    const speedKmh = this.getSpeedKmh();
    const forwardSpeed = this.getForwardSpeedMs();

    // 1. Surface-dependent grip & rumble physics (arcade-sim planted grip)
    let targetGrip = 5.6;
    this.cameraShake = 0;

    if (surface === 'kerb') {
      targetGrip = 3.8;
      if (speedKmh > 15) {
        this.rumbleTime += dt * 55;
        const rumbleForce = Math.sin(this.rumbleTime) * 1800;
        this.chassisBody.applyLocalForce(new CANNON.Vec3(0, rumbleForce, 0), new CANNON.Vec3(0.4, 0, 0));
        this.cameraShake = Math.min(0.08, (speedKmh / 220) * 0.08);
      }
    } else if (surface === 'grass') {
      targetGrip = 2.2;
      if (speedKmh > 8) {
        this.rumbleTime += dt * 36;
        const bumpY = (Math.sin(this.rumbleTime) + Math.cos(this.rumbleTime * 1.43)) * 2200;
        const bumpRoll = Math.sin(this.rumbleTime * 0.8) * 900;
        this.chassisBody.applyLocalForce(new CANNON.Vec3(0, bumpY, 0), new CANNON.Vec3(0, 0, 0.5));
        const worldTorque = this.chassisBody.quaternion.vmult(new CANNON.Vec3(0, 0, bumpRoll));
        this.chassisBody.torque.vadd(worldTorque, this.chassisBody.torque);
        this.cameraShake = Math.min(0.16, (speedKmh / 160) * 0.16);

        // Grass rolling drag slows the car down realistically
        const dragFactor = -95;
        this.chassisBody.applyForce(
          new CANNON.Vec3(
            this.chassisBody.velocity.x * dragFactor,
            0,
            this.chassisBody.velocity.z * dragFactor
          )
        );
      }
    }

    for (let i = 0; i < 4; i++) {
      this.vehicle.wheelInfos[i].frictionSlip = targetGrip;
    }

    // 2. Aerodynamic Downforce & Drag (capped safely so suspension never bottoms out)
    const speedMs = speedKmh / 3.6;
    const downforce = Math.min(7200, 0.85 * speedMs * speedMs);
    this.chassisBody.applyLocalForce(new CANNON.Vec3(0, -downforce, 0), new CANNON.Vec3(0, 0, 0));

    // Aerodynamic drag (caps top speed around ~315 km/h)
    const aeroDrag = 0.42 * speedMs;
    this.chassisBody.applyForce(
      new CANNON.Vec3(
        -this.chassisBody.velocity.x * aeroDrag,
        0,
        -this.chassisBody.velocity.z * aeroDrag
      )
    );

    // DRS timers
    if (this.drsCooldown > 0) this.drsCooldown = Math.max(0, this.drsCooldown - dt);
    if (this.drsActive) {
      this.drsTimer -= dt;
      if (this.drsTimer <= 0) this.drsActive = false;
    }
    if (this.drsFlapMesh) {
      this.drsFlapMesh.rotation.x = this.drsActive ? 0.05 : 0.35;
    }

    // Lateral G calculation
    const rightVec = new CANNON.Vec3(1, 0, 0);
    const worldRight = this.chassisBody.quaternion.vmult(rightVec);
    const dvx = (this.chassisBody.velocity.x - this.prevVel.x) / Math.max(0.001, dt);
    const dvz = (this.chassisBody.velocity.z - this.prevVel.z) / Math.max(0.001, dt);
    this.lateralG = Math.abs(dvx * worldRight.x + dvz * worldRight.z) / 9.81;
    this.prevVel.set(this.chassisBody.velocity.x, this.chassisBody.velocity.y, this.chassisBody.velocity.z);

    // 3. Engine Force & Braking (WASD + Analog Gamepad/Gyro) - negative engineForce drives +Z forward in cannon-es
    const dmgFactor = this.damageEnabled ? Math.max(0.25, 1 - this.damage / 180) : 1;
    const maxEngineForce = (this.drsActive ? 7900 : 6800) * dmgFactor;
    const maxReverseForce = 2800;
    const maxBrakeForce = 100;

    let engineForce = 0;
    let brakeForce = 0;
    const totaled = this.damageEnabled && this.damage >= 100;
    const rawThrottle = totaled ? 0 : (controls.forward ? 1 : Math.min(1, Math.max(0, controls.analogThrottle || 0)));
    const rawBrake = totaled ? 1 : (controls.backward ? 1 : Math.min(1, Math.max(0, controls.analogBrake || 0)));
    let throttleInput = rawThrottle;
    let brakeInput = rawBrake;

    // Gear torque multipliers for realistic automatic transmission feel
    const gearTorqueMult = [1.35, 1.22, 1.1, 1.0, 0.92, 0.84, 0.76, 0.7];
    const activeGearMult = gearTorqueMult[Math.max(0, Math.min(7, this.autoGearNum - 1))];

    if (rawThrottle > 0.05) {
      if (forwardSpeed < -1.5) {
        brakeForce = maxBrakeForce * rawThrottle;
      } else if (this.shiftCooldown <= 0) {
        engineForce = -maxEngineForce * activeGearMult * rawThrottle;
      }
    }

    if (rawBrake > 0.05) {
      if (forwardSpeed > 1.5) {
        brakeForce = maxBrakeForce * rawBrake;
      } else {
        engineForce = maxReverseForce * rawBrake;
      }
    }

    if (controls.handbrake) {
      brakeForce = maxBrakeForce * 1.25;
      brakeInput = 1;
    }

    // Rear-wheel drive
    this.vehicle.applyEngineForce(engineForce, 2);
    this.vehicle.applyEngineForce(engineForce, 3);

    // Balanced ABS-style 4-wheel brakes (prevents rear snap-spin on hard braking)
    this.vehicle.setBrake(brakeForce * 1.0, 0);
    this.vehicle.setBrake(brakeForce * 1.0, 1);
    this.vehicle.setBrake(brakeForce * 0.95, 2);
    this.vehicle.setBrake(brakeForce * 0.95, 3);
    if (brakeForce > 5 && speedKmh > 15) {
      this.chassisBody.angularVelocity.y *= 0.94;
    }

    // Brake light glow
    if (this.brakeLightMat) {
      this.brakeLightMat.emissiveIntensity = brakeInput > 0.1 ? 4.5 : 1.0;
    }

    // 4. Speed-sensitive Steering (Digital + Analog)
    const maxSteerLow = 0.44;
    const maxSteerHigh = 0.14;
    const steerT = Math.min(1, speedKmh / 240);
    const maxSteer = maxSteerLow + (maxSteerHigh - maxSteerLow) * steerT;

    let targetSteerDir = 0;
    if (controls.left) targetSteerDir += 1;
    if (controls.right) targetSteerDir -= 1;
    if (Math.abs(controls.analogSteer || 0) > 0.01) {
      targetSteerDir = Math.max(-1, Math.min(1, controls.analogSteer));
    }
    // Smooth steering interpolation for silky corner entry
    this.smoothSteerDir += (targetSteerDir - this.smoothSteerDir) * Math.min(1, dt * 14);
    const steerValue = this.smoothSteerDir * maxSteer;
    this.wheelSteerAngle = steerValue;

    this.vehicle.setSteeringValue(steerValue, 0);
    this.vehicle.setSteeringValue(steerValue, 1);

    // 5. Automatic 8-speed F1 transmission with hysteresis
    if (this.shiftCooldown > 0) {
      this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    }

    if (forwardSpeed < -0.5) {
      this.currentGear = 'R';
      this.autoGearNum = 1;
      this.rpmRatio = Math.min(0.95, 0.25 + Math.abs(speedKmh) / 80);
    } else if (speedKmh < 3 && throttleInput === 0) {
      this.currentGear = 'N';
      this.autoGearNum = 1;
      this.rpmRatio = 0.16;
    } else {
      const gearMaxSpeeds = [70, 112, 154, 196, 236, 272, 304, 345];
      const gearMinSpeeds = [0, 50, 88, 128, 168, 208, 245, 278];

      if (this.autoGearNum < 8 && speedKmh > gearMaxSpeeds[this.autoGearNum - 1] * 0.94) {
        this.autoGearNum += 1;
        this.shiftCooldown = 0.08;
      } else if (this.autoGearNum > 1 && speedKmh < gearMinSpeeds[this.autoGearNum - 1]) {
        this.autoGearNum -= 1;
      }

      this.currentGear = String(this.autoGearNum);
      const low = this.autoGearNum === 1 ? 0 : gearMinSpeeds[this.autoGearNum - 1] * 0.85;
      const high = gearMaxSpeeds[this.autoGearNum - 1];
      this.rpmRatio = Math.min(1, Math.max(0.28, (speedKmh - low) / (high - low)));
    }

    // 6. Sync Three.js meshes with Cannon-es bodies
    this.carGroup.position.copy(this.chassisBody.position);
    this.carGroup.quaternion.copy(this.chassisBody.quaternion);

    for (let i = 0; i < this.vehicle.wheelInfos.length; i++) {
      this.vehicle.updateWheelTransform(i);
      const t = this.vehicle.wheelInfos[i].worldTransform;
      this.wheelMeshes[i].position.copy(t.position);
      this.wheelMeshes[i].quaternion.copy(t.quaternion);
    }

    const currentCollision = this.collisionIntensity;
    this.collisionIntensity = Math.max(0, this.collisionIntensity - dt * 4.5);

    return {
      speedKmh,
      gear: this.currentGear,
      rpmRatio: this.rpmRatio,
      throttle: throttleInput,
      brake: brakeInput,
      steerAngle: this.wheelSteerAngle,
      lateralG: this.lateralG,
      collisionIntensity: currentCollision,
      drsActive: this.drsActive,
      drsReady: this.drsCooldown <= 0,
      damage: Math.round(this.damage),
    };
  }
}

export class RemoteF1Car {
  constructor(scene, world, { id, name, color }) {
    this.scene = scene;
    this.world = world;
    this.id = id;
    this.name = name || 'Rakip';
    this.color = color || '#00e5ff';

    this.targetPos = new THREE.Vector3();
    this.targetQuat = new THREE.Quaternion();
    this.targetSteer = 0;
    this.speedKmh = 0;
    this.lap = 1;
    this.bestLapMs = null;
    this.progress = 0;
    this.finished = false;
    this.wheelSpin = 0;

    this.group = new THREE.Group();
    this.frontWheels = [];
    this.allWheels = [];

    this.buildMesh();
    this.buildNameTag();
    this.buildProxyCollider();
    this.scene.add(this.group);
  }

  buildMesh() {
    const livery = new THREE.MeshStandardMaterial({ color: this.color, metalness: 0.55, roughness: 0.25 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x161920, metalness: 0.35, roughness: 0.55 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xb0b8c4, metalness: 0.85, roughness: 0.25 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.06, 4.1), carbon);
    floor.position.set(0, -0.05, -0.05);
    const tub = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.36, 2.35), livery);
    tub.position.set(0, 0.16, 0.25);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 1.35), livery);
    nose.position.set(0, 0.1, 1.95);
    const fw = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.05, 0.48), carbon);
    fw.position.set(0, 0, 2.55);
    const podL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.3, 1.65), livery);
    podL.position.set(0.56, 0.14, -0.15);
    const podR = podL.clone();
    podR.position.x = -0.56;
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.38, 1.55), livery);
    eng.position.set(0, 0.26, -1.05);
    const rw = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.36), livery);
    rw.position.set(0, 0.72, -2.15);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    helmet.position.set(0, 0.42, 0.05);

    this.group.add(floor, tub, nose, fw, podL, podR, eng, rw, helmet);

    const wheelCoords = [
      [0.98, 0.0, 1.65, true],
      [-0.98, 0.0, 1.65, true],
      [1.02, 0.0, -1.55, false],
      [-1.02, 0.0, -1.55, false],
    ];
    for (const [wx, wy, wz, isFront] of wheelCoords) {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, wz);
      const r = isFront ? 0.36 : 0.38;
      const w = isFront ? 0.34 : 0.44;
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 18), carbon);
      tire.rotation.z = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.01, 10), rimMat);
      rim.rotation.z = Math.PI / 2;
      wg.add(tire, rim);
      this.group.add(wg);
      this.allWheels.push(wg);
      if (isFront) this.frontWheels.push(wg);
    }
  }

  buildNameTag() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(6, 12, 26, 0.78)';
    ctx.fillRect(10, 10, 236, 44);
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.name, 128, 33);

    const tex = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(0, 1.65, 0);
    sprite.scale.set(3.2, 0.8, 1);
    this.group.add(sprite);
  }

  buildProxyCollider() {
    // Kinematic body for optional non-ghost collisions
    this.proxyBody = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      collisionFilterGroup: 2,
      collisionFilterMask: 4,
    });
    this.proxyBody.addShape(new CANNON.Box(new CANNON.Vec3(0.95, 0.45, 2.25)));
    this.world.addBody(this.proxyBody);
  }

  setGhostMode(ghost) {
    this.proxyBody.collisionResponse = !ghost;
    this.proxyBody.collisionFilterMask = ghost ? 0 : 4;
  }

  applyNetworkState(s) {
    this.targetPos.set(s.x, s.y, s.z);
    this.targetQuat.set(s.qx, s.qy, s.qz, s.qw);
    this.targetSteer = s.steerAngle || 0;
    this.speedKmh = s.speedKmh || 0;
    this.lap = s.lap || 1;
    this.bestLapMs = s.bestLapMs ?? null;
    this.progress = s.progress || 0;
    this.finished = !!s.finished;
  }

  update(dt) {
    const alpha = 1 - Math.exp(-16 * dt);
    this.group.position.lerp(this.targetPos, alpha);
    this.group.quaternion.slerp(this.targetQuat, alpha);

    this.proxyBody.position.set(this.group.position.x, this.group.position.y + 0.2, this.group.position.z);
    this.proxyBody.quaternion.set(this.group.quaternion.x, this.group.quaternion.y, this.group.quaternion.z, this.group.quaternion.w);

    for (const fw of this.frontWheels) {
      fw.rotation.y = this.targetSteer;
    }
    this.wheelSpin += (this.speedKmh / 3.6) * dt * 2.5;
    for (const w of this.allWheels) {
      w.children[0].rotation.x = this.wheelSpin;
    }
  }

  destroy() {
    this.scene.remove(this.group);
    this.world.removeBody(this.proxyBody);
  }
}
