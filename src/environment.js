import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export class EnvironmentManager {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.isNight = false;
    this.floodlights = [];
    this.lampMeshes = [];

    // Generate realistic PBR environment reflections for car paint & carbon fiber
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 0.85;
    pmrem.dispose();

    // Atmospheric Gradient Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1f6fd6) },
        bottomColor: { value: new THREE.Color(0xaed9f5) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          float t = pow(max(h, 0.0), 0.55);
          gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(950, 32, 20), this.skyMat);
    this.scene.add(this.skyDome);

    // Ambient / Hemisphere light
    this.hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x2f4f2f, 0.95);
    this.scene.add(this.hemiLight);

    // Main Sun / Moon Directional Light
    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 2.2);
    this.sunLight.position.set(220, 260, 140);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 750;
    const d = 340;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Glowing sun disc
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(18, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff4d2 })
    );
    this.sunDisc.position.set(440, 380, 280);
    this.scene.add(this.sunDisc);

    // Starfield for night mode
    this.stars = this.createStarfield();
    this.scene.add(this.stars);

    this.applyMode(false);
  }

  createStarfield() {
    const count = 1100;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 820;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) + 20;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xdbe9ff, size: 1.6, sizeAttenuation: false });
    const points = new THREE.Points(geo, mat);
    points.visible = false;
    return points;
  }

  registerFloodlight(light, lampMesh) {
    this.floodlights.push(light);
    this.lampMeshes.push(lampMesh);
    light.visible = this.isNight;
    if (lampMesh && lampMesh.material) {
      lampMesh.material.emissiveIntensity = this.isNight ? 2.5 : 0.1;
    }
  }

  toggle() {
    this.applyMode(!this.isNight);
    return this.isNight;
  }

  applyMode(night) {
    this.isNight = night;
    if (night) {
      this.skyMat.uniforms.topColor.value.setHex(0x02040c);
      this.skyMat.uniforms.bottomColor.value.setHex(0x0c1736);
      this.scene.fog = new THREE.FogExp2(0x060b1c, 0.0018);
      this.scene.environmentIntensity = 0.45;
      this.hemiLight.color.setHex(0x263966);
      this.hemiLight.groundColor.setHex(0x0a0d14);
      this.hemiLight.intensity = 0.5;
      this.sunLight.color.setHex(0x6b8cff);
      this.sunLight.intensity = 0.5;
      this.sunLight.position.set(-160, 180, -100);
      this.sunDisc.visible = false;
      this.stars.visible = true;
      this.renderer.toneMappingExposure = 1.2;
    } else {
      this.skyMat.uniforms.topColor.value.setHex(0x1f6fd6);
      this.skyMat.uniforms.bottomColor.value.setHex(0xb8e0f8);
      this.scene.fog = new THREE.FogExp2(0x9bd0ef, 0.00085);
      this.scene.environmentIntensity = 0.9;
      this.hemiLight.color.setHex(0xe5f4ff);
      this.hemiLight.groundColor.setHex(0x2e4c2e);
      this.hemiLight.intensity = 1.0;
      this.sunLight.color.setHex(0xfff5e4);
      this.sunLight.intensity = 2.2;
      this.sunLight.position.set(220, 260, 140);
      this.sunDisc.visible = true;
      this.stars.visible = false;
      this.renderer.toneMappingExposure = 1.05;
    }

    for (const light of this.floodlights) {
      light.visible = night;
    }
    for (const mesh of this.lampMeshes) {
      if (mesh && mesh.material) {
        mesh.material.emissiveIntensity = night ? 2.8 : 0.05;
      }
    }
  }
}
