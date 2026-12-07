import * as THREE from 'three';
import * as CANNON from 'cannon-es';

export class F1Track {
  constructor(scene, world, envManager) {
    this.scene = scene;
    this.world = world;
    this.envManager = envManager;

    this.trackHalfWidth = 10.5;
    this.kerbWidth = 1.9;
    this.barrierOffset = 18.5;
    this.samplesCount = 560;
    this.startLightMats = [];

    this.curve = this.createTrackCurve();
    this.samples = this.buildSamples();

    this.createGround();
    this.createRunoffZones();
    this.createAsphaltRibbon();
    this.createKerbs();
    this.createStartFinishGate();
    this.createBarriersAndPhysics();
    this.createGrandstandsAndCrowd();
    this.createPitBuilding();
    this.createSceneryTrees();
    this.createDistantMountains();
    this.createFloodlights();
  }

  createTrackCurve() {
    // Large ~1.85x Grand Prix circuit
    const pts = [
      new THREE.Vector3(0, 0, 155),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -165),
      new THREE.Vector3(58, 0, -270),
      new THREE.Vector3(180, 0, -260),
      new THREE.Vector3(265, 0, -175),
      new THREE.Vector3(248, 0, -45),
      new THREE.Vector3(158, 0, 20),
      new THREE.Vector3(175, 0, 125),
      new THREE.Vector3(275, 0, 198),
      new THREE.Vector3(236, 0, 308),
      new THREE.Vector3(90, 0, 326),
      new THREE.Vector3(8, 0, 265),
    ];
    return new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  }

  buildSamples() {
    const samples = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.samplesCount; i++) {
      const t = i / this.samplesCount;
      const point = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      samples.push({ t, point, tangent, right });
    }
    return samples;
  }

  createAsphaltTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1f222a';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 16000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 24 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Crisp white track limit lines
    ctx.fillStyle = 'rgba(245, 248, 252, 0.9)';
    ctx.fillRect(8, 0, 10, 512);
    ctx.fillRect(494, 0, 10, 512);

    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.35, 'rgba(8,10,14,0.28)');
    grad.addColorStop(0.65, 'rgba(8,10,14,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 130);
    tex.anisotropy = 8;
    return tex;
  }

  createKerbTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const stripeCount = 4;
    const h = 256 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#e6192e' : '#f5f7fa';
      ctx.fillRect(0, i * h, 64, h);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 210);
    tex.anisotropy = 8;
    return tex;
  }

  createGrassTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#234722';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 12000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? '#2b5529' : '#1b3a1a';
      ctx.fillRect(x, y, 3, 3);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(85, 85);
    return tex;
  }

  createGround() {
    const grassGeo = new THREE.PlaneGeometry(2400, 2400);
    const grassMat = new THREE.MeshStandardMaterial({
      map: this.createGrassTexture(),
      roughness: 0.95,
      metalness: 0.0,
    });
    const grassMesh = new THREE.Mesh(grassGeo, grassMat);
    grassMesh.rotation.x = -Math.PI / 2;
    grassMesh.receiveShadow = true;
    this.scene.add(grassMesh);

    const groundShape = new CANNON.Plane();
    const groundBody = new CANNON.Body({
      mass: 0,
      collisionFilterGroup: 1,
      collisionFilterMask: -1,
    });
    groundBody.addShape(groundShape);
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);
  }

  buildRibbonGeometry(innerOffset, outerOffset, yHeight) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const n = this.samples.length;
    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const pInner = s.point.clone().addScaledVector(s.right, innerOffset);
      const pOuter = s.point.clone().addScaledVector(s.right, outerOffset);
      positions.push(pInner.x, yHeight, pInner.z);
      positions.push(pOuter.x, yHeight, pOuter.z);
      const v = i / n;
      uvs.push(0, v);
      uvs.push(1, v);
      if (i < n) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  createAsphaltRibbon() {
    const geo = this.buildRibbonGeometry(-this.trackHalfWidth, this.trackHalfWidth, 0.02);

    // Procedural normal & roughness maps for micro-grain asphalt specular glints
    const normCanvas = document.createElement('canvas');
    normCanvas.width = 256;
    normCanvas.height = 256;
    const nctx = normCanvas.getContext('2d');
    nctx.fillStyle = 'rgb(128,128,255)';
    nctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const nx = 110 + Math.floor(Math.random() * 36);
      const ny = 110 + Math.floor(Math.random() * 36);
      nctx.fillStyle = `rgb(${nx},${ny},255)`;
      nctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    const normTex = new THREE.CanvasTexture(normCanvas);
    normTex.wrapS = THREE.RepeatWrapping;
    normTex.wrapT = THREE.RepeatWrapping;
    normTex.repeat.set(4, 220);

    const mat = new THREE.MeshStandardMaterial({
      map: this.createAsphaltTexture(),
      normalMap: normTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.62,
      metalness: 0.16,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  createKerbs() {
    const kerbMat = new THREE.MeshStandardMaterial({
      map: this.createKerbTexture(),
      roughness: 0.62,
      metalness: 0.05,
    });
    const leftGeo = this.buildRibbonGeometry(-this.trackHalfWidth - this.kerbWidth, -this.trackHalfWidth, 0.04);
    const rightGeo = this.buildRibbonGeometry(this.trackHalfWidth, this.trackHalfWidth + this.kerbWidth, 0.04);
    const leftKerb = new THREE.Mesh(leftGeo, kerbMat);
    const rightKerb = new THREE.Mesh(rightGeo, kerbMat);
    leftKerb.receiveShadow = true;
    rightKerb.receiveShadow = true;
    this.scene.add(leftKerb, rightKerb);
  }

  createRunoffZones() {
    const runoffMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d42,
      roughness: 0.92,
      metalness: 0.02,
    });
    const innerEdge = this.trackHalfWidth + this.kerbWidth;
    const outerEdge = this.barrierOffset;
    const leftRunoff = new THREE.Mesh(this.buildRibbonGeometry(-outerEdge, -innerEdge, 0.01), runoffMat);
    const rightRunoff = new THREE.Mesh(this.buildRibbonGeometry(innerEdge, outerEdge, 0.01), runoffMat);
    leftRunoff.receiveShadow = true;
    rightRunoff.receiveShadow = true;
    this.scene.add(leftRunoff, rightRunoff);
  }

  createSceneryTrees() {
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
    const leafGeo = new THREE.ConeGeometry(2.8, 7.5, 7);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1e4d2b, roughness: 0.85 });

    const treePositions = [];
    for (let i = 0; i < 220; i++) {
      const x = (Math.random() - 0.5) * 950 + 120;
      const z = (Math.random() - 0.5) * 950;
      const info = this.getTrackInfoAt(x, z);
      if (info.distanceFromCenter > this.barrierOffset + 22) {
        treePositions.push([x, z, 0.75 + Math.random() * 0.7]);
      }
    }

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, treePositions.length);
    trunks.castShadow = true;
    leaves.castShadow = true;

    const dummy = new THREE.Object3D();
    treePositions.forEach(([x, z, s], idx) => {
      dummy.position.set(x, 1.6 * s, z);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(x, 5.8 * s, z);
      dummy.updateMatrix();
      leaves.setMatrixAt(idx, dummy.matrix);
    });
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    this.scene.add(trunks, leaves);
  }

  createDistantMountains() {
    const peakCount = 36;
    const geo = new THREE.ConeGeometry(95, 130, 6);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1d293a,
      roughness: 0.95,
      metalness: 0.05,
    });
    const inst = new THREE.InstancedMesh(geo, mat, peakCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < peakCount; i++) {
      const a = (i / peakCount) * Math.PI * 2;
      const r = 680 + Math.random() * 160;
      const sy = 0.7 + Math.random() * 1.1;
      dummy.position.set(Math.cos(a) * r + 120, 50 * sy, Math.sin(a) * r);
      dummy.rotation.y = Math.random() * Math.PI;
      dummy.scale.set(1.1 + Math.random() * 0.7, sy, 1.1 + Math.random() * 0.7);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);
  }

  createStartFinishGate() {
    const startSample = this.samples[0];

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const cols = 16;
    const rows = 4;
    const cw = 256 / cols;
    const ch = 64 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#111111';
        ctx.fillRect(c * cw, r * ch, cw, ch);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    const lineGeo = new THREE.PlaneGeometry(this.trackHalfWidth * 2, 3.6);
    const lineMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const lineMesh = new THREE.Mesh(lineGeo, lineMat);
    lineMesh.rotation.x = -Math.PI / 2;
    const angle = Math.atan2(startSample.tangent.x, startSample.tangent.z);
    lineMesh.rotation.z = angle;
    lineMesh.position.copy(startSample.point).setY(0.035);
    lineMesh.receiveShadow = true;
    this.scene.add(lineMesh);

    const gantryGroup = new THREE.Group();
    const pillarGeo = new THREE.BoxGeometry(1.0, 8.2, 1.0);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1b202c, metalness: 0.75, roughness: 0.25 });

    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-this.trackHalfWidth - 2.4, 4.1, 0);
    leftPillar.castShadow = true;

    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(this.trackHalfWidth + 2.4, 4.1, 0);
    rightPillar.castShadow = true;

    const bannerGeo = new THREE.BoxGeometry(this.trackHalfWidth * 2 + 5.8, 2.0, 1.2);
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0x0e1422,
      emissive: 0x00e5ff,
      emissiveIntensity: 0.4,
      metalness: 0.6,
      roughness: 0.25,
    });
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(0, 7.8, 0);
    banner.castShadow = true;

    this.startLightMats = [];
    for (let i = -2; i <= 2; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x330810,
        emissive: 0xff1e42,
        emissiveIntensity: 0.1,
      });
      const lightBulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 14), mat);
      lightBulb.position.set(i * 1.35, 6.6, 0.65);
      gantryGroup.add(lightBulb);
      this.startLightMats.push(mat);
    }

    gantryGroup.add(leftPillar, rightPillar, banner);
    gantryGroup.position.copy(startSample.point);
    gantryGroup.rotation.y = angle;
    this.scene.add(gantryGroup);
  }

  setStartLights(litCount) {
    for (let i = 0; i < this.startLightMats.length; i++) {
      this.startLightMats[i].emissiveIntensity = i < litCount ? 3.5 : 0.08;
    }
  }

  createBarriersAndPhysics() {
    const barrierMatRed = new THREE.MeshStandardMaterial({ color: 0xd91c2b, roughness: 0.45, metalness: 0.25 });
    const barrierMatWhite = new THREE.MeshStandardMaterial({ color: 0xeaf0f6, roughness: 0.45, metalness: 0.25 });
    const step = 4;
    const n = this.samples.length;

    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i += step) {
        const s1 = this.samples[i];
        const s2 = this.samples[(i + step) % n];

        const p1 = s1.point.clone().addScaledVector(s1.right, side * this.barrierOffset);
        const p2 = s2.point.clone().addScaledVector(s2.right, side * this.barrierOffset);

        const mid = p1.clone().add(p2).multiplyScalar(0.5);
        const dir = p2.clone().sub(p1);
        const len = dir.length();
        const yaw = Math.atan2(dir.x, dir.z);

        const wallGeo = new THREE.BoxGeometry(0.85, 1.45, len + 0.45);
        const mat = Math.floor(i / step) % 2 === 0 ? barrierMatRed : barrierMatWhite;
        const wallMesh = new THREE.Mesh(wallGeo, mat);
        wallMesh.position.set(mid.x, 0.725, mid.z);
        wallMesh.rotation.y = yaw;
        wallMesh.castShadow = true;
        wallMesh.receiveShadow = true;
        this.scene.add(wallMesh);

        const halfExtents = new CANNON.Vec3(0.5, 1.1, (len + 0.5) * 0.5);
        const body = new CANNON.Body({
          mass: 0,
          collisionFilterGroup: 2,
          collisionFilterMask: 4,
        });
        body.addShape(new CANNON.Box(halfExtents));
        body.position.set(mid.x, 0.9, mid.z);
        body.quaternion.setFromEuler(0, yaw, 0);
        this.world.addBody(body);
      }
    }
  }

  createGrandstandsAndCrowd() {
    const standSpots = [
      { idx: 18, side: 1 },
      { idx: 45, side: -1 },
      { idx: 145, side: 1 },
      { idx: 330, side: 1 },
    ];

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x2c3344, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x161c2a, metalness: 0.6, roughness: 0.35 });
    const neonTrimMat = new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00e5ff, emissiveIntensity: 0.8 });

    const crowdGeo = new THREE.BoxGeometry(0.55, 0.9, 0.55);
    const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    const crowdColors = [0xff1e42, 0x00e5ff, 0xffd54f, 0xffffff, 0x00ff88, 0xff6b00, 0x7c4dff];

    for (const spot of standSpots) {
      const s = this.samples[spot.idx % this.samples.length];
      const pos = s.point.clone().addScaledVector(s.right, spot.side * (this.barrierOffset + 12));
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);

      const stand = new THREE.Group();
      stand.position.copy(pos);
      stand.rotation.y = yaw + (spot.side === 1 ? Math.PI : 0);

      // 4 stepped tiers
      for (let t = 0; t < 4; t++) {
        const tier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4 + t * 1.3, 38), concreteMat);
        tier.position.set(t * 2.8, (1.4 + t * 1.3) * 0.5, 0);
        tier.castShadow = true;
        tier.receiveShadow = true;
        stand.add(tier);
      }

      // Roof canopy
      const roof = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.4, 40), roofMat);
      roof.position.set(4.5, 9.5, 0);
      roof.rotation.z = -0.15;
      roof.castShadow = true;
      stand.add(roof);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 40), neonTrimMat);
      trim.position.set(-1.5, 8.6, 0);
      stand.add(trim);

      // Instanced spectator crowd (~140 per grandstand)
      const count = 140;
      const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, count);
      const dummy = new THREE.Object3D();
      const color = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const tierIdx = i % 4;
        const zOff = ((Math.floor(i / 4) / 35) - 0.5) * 35 + (Math.random() - 0.5) * 0.5;
        dummy.position.set(tierIdx * 2.8 + (Math.random() - 0.5) * 0.8, 1.85 + tierIdx * 1.3, zOff);
        dummy.updateMatrix();
        crowd.setMatrixAt(i, dummy.matrix);
        color.setHex(crowdColors[Math.floor(Math.random() * crowdColors.length)]);
        crowd.setColorAt(i, color);
      }
      crowd.instanceMatrix.needsUpdate = true;
      if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
      stand.add(crowd);

      this.scene.add(stand);
    }
  }

  createPitBuilding() {
    const s = this.samples[545];
    const pos = s.point.clone().addScaledVector(s.right, -(this.barrierOffset + 13));
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);

    const pit = new THREE.Group();
    pit.position.copy(pos);
    pit.rotation.y = yaw;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(14, 7.5, 68),
      new THREE.MeshStandardMaterial({ color: 0x181e2c, metalness: 0.5, roughness: 0.4 })
    );
    body.position.set(0, 3.75, 0);
    body.castShadow = true;
    body.receiveShadow = true;

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 2.2, 62),
      new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00e5ff, emissiveIntensity: 0.55, roughness: 0.1 })
    );
    glass.position.set(7.05, 5.4, 0);

    pit.add(body, glass);
    this.scene.add(pit);
  }

  createFloodlights() {
    const towerCount = 18;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, metalness: 0.7, roughness: 0.35 });

    for (let i = 0; i < towerCount; i++) {
      const idx = Math.floor((i / towerCount) * this.samples.length);
      const s = this.samples[idx];
      const side = i % 2 === 0 ? 1 : -1;
      const pos = s.point.clone().addScaledVector(s.right, side * (this.barrierOffset + 5.5));

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 16, 8), poleMat);
      pole.position.set(pos.x, 8, pos.z);
      pole.castShadow = true;
      this.scene.add(pole);

      const lampMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x99d9ff,
        emissiveIntensity: 0.05,
      });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.9, 1.2), lampMat);
      lamp.position.set(pos.x, 16.2, pos.z);
      lamp.lookAt(s.point.x, 0, s.point.z);
      this.scene.add(lamp);

      const pointLight = new THREE.PointLight(0xc2e6ff, 260, 105, 1.5);
      pointLight.position.set(pos.x, 15.2, pos.z);
      this.scene.add(pointLight);

      this.envManager.registerFloodlight(pointLight, lamp);
    }
  }

  getStartTransform() {
    const s = this.samples[0];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    return {
      position: new THREE.Vector3(s.point.x, 0.9, s.point.z),
      yaw,
    };
  }

  getTrackInfoAt(x, z) {
    let minDistSq = Infinity;
    let bestIdx = 0;

    for (let i = 0; i < this.samples.length; i++) {
      const p = this.samples[i].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) {
        minDistSq = d2;
        bestIdx = i;
      }
    }

    const s = this.samples[bestIdx];
    const dist = Math.sqrt(minDistSq);

    let surface = 'grass';
    if (dist <= this.trackHalfWidth) {
      surface = 'asphalt';
    } else if (dist <= this.trackHalfWidth + this.kerbWidth) {
      surface = 'kerb';
    }

    return {
      t: s.t,
      distanceFromCenter: dist,
      surface,
      sample: s,
    };
  }
}
