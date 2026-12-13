/* museum-game.js — Folio-2025 Matching-Style Open 3D Car Museum
   Keeps the single folio-2025 car (default.glb) & low-poly palette aesthetic */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MuseumMultiplayer } from './museum-multiplayer.js';

/* ── Synthesized Car Engine, Horn & Chime Audio ── */
class MuseumCarAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.engineOsc = null;
    this.engineGain = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggle() {
    this.ensure();
    if (!this.ctx) return false;
    if (this.enabled) {
      this.stopEngine();
      return false;
    }
    this.startEngine();
    return true;
  }

  startEngine() {
    if (!this.ctx || this.enabled) return;
    this.enabled = true;
    const now = this.ctx.currentTime;
    this.engineOsc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    this.engineGain = this.ctx.createGain();

    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.setValueAtTime(52, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(200, now);
    this.engineGain.gain.setValueAtTime(0.035, now);

    this.engineOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start(now);
  }

  updateEngine(speedRatio, boosting) {
    if (!this.enabled || !this.engineOsc || !this.ctx) return;
    const targetFreq = 48 + speedRatio * 100 + (boosting ? 35 : 0);
    this.engineOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
    this.engineGain.gain.setTargetAtTime(0.03 + speedRatio * 0.035, this.ctx.currentTime, 0.08);
  }

  stopEngine() {
    this.enabled = false;
    if (this.engineOsc) {
      try { this.engineOsc.stop(); } catch (_) {}
      this.engineOsc = null;
    }
  }

  playHorn() {
    this.ensure();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [349.23, 440.0].forEach((freq) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.08, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  playChime(freq = 659.25) {
    if (!this.enabled) return;
    this.ensure();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.085, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.55);
  }
}

/* ── Procedural Folio-2025 Playground Terrain (Grass + Terracotta Dirt + Aqua Rim) ── */
function createFolioGroundTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512;
  const cy = 512;

  // Outer ocean/lagoon deep gradient (#13375f -> #5bc2b9 -> #b87c52) matching Terrain.js
  const outerGrad = ctx.createRadialGradient(cx, cy, 240, cx, cy, 512);
  outerGrad.addColorStop(0.0, '#b57b52');
  outerGrad.addColorStop(0.62, '#c88c58');
  outerGrad.addColorStop(0.76, '#4faea6');
  outerGrad.addColorStop(0.92, '#18426b');
  outerGrad.addColorStop(1.0, '#102b4b');
  ctx.fillStyle = outerGrad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Soft warm terracotta soil across inner playground
  ctx.fillStyle = '#ad754e';
  ctx.beginPath();
  ctx.arc(cx, cy, 355, 0, Math.PI * 2);
  ctx.fill();

  // Playground olive-green grass meadow patches (folio-2025 grass #b8b62e calibrated cleanly)
  const grassMeadows = [
    [285, 285, 138], [739, 285, 138],
    [285, 739, 138], [739, 739, 138],
    [210, 512, 68], [814, 512, 68],
    [512, 210, 68], [512, 814, 68]
  ];
  grassMeadows.forEach(([gx, gy, r]) => {
    const g = ctx.createRadialGradient(gx, gy, r * 0.25, gx, gy, r);
    g.addColorStop(0.0, '#9ea32c');
    g.addColorStop(0.72, '#8b9127');
    g.addColorStop(1.0, 'rgba(173, 117, 78, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.fill();
  });

  // Warm sandy dirt cross-roads & outer promenade ring
  ctx.strokeStyle = 'rgba(222, 165, 110, 0.52)';
  ctx.lineWidth = 44;
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle folio playground coordinate speckles & tufts
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 224, 178, 0.08)' : 'rgba(42, 24, 16, 0.08)';
    ctx.fillRect(Math.random() * 1024, Math.random() * 1024, 2 + Math.random() * 4, 2 + Math.random() * 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = (text || '').split(/\s+/);
  let line = '';
  let currY = y;
  for (let i = 0; i < words.length; i++) {
    const test = line + words[i] + ' ';
    if (ctx.measureText(test).width > maxWidth && i > 0) {
      ctx.fillText(line.trim(), x, currY);
      line = words[i] + ' ';
      currY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line.trim()) ctx.fillText(line.trim(), x, currY);
}

function createPlacardTexture({
  eyebrow = '',
  title = '',
  body = '',
  footer = '',
  bgTop = '#251b36',
  bgBot = '#171024',
  accent = '#ffb870',
  textColor = '#f5ece1',
  width = 640,
  height = 800
}) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#ff8a47';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, width - 36, height - 36);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, width - 60, height - 60);
  ctx.globalAlpha = 1;

  if (eyebrow) {
    ctx.fillStyle = accent;
    ctx.font = '700 20px "Quicksand", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(eyebrow.toUpperCase(), width / 2, 86);
  }

  ctx.fillStyle = textColor;
  ctx.font = '700 40px "Playfair Display", Georgia, serif';
  ctx.textAlign = 'center';
  wrapText(ctx, title, width / 2, 152, width - 110, 48);

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 55, 224);
  ctx.lineTo(width / 2 + 55, 224);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = textColor;
  ctx.globalAlpha = 0.9;
  ctx.font = '600 27px "Quicksand", "Noto Sans Gujarati", sans-serif';
  wrapText(ctx, body, width / 2, 294, width - 116, 40);
  ctx.globalAlpha = 1;

  if (footer) {
    ctx.fillStyle = accent;
    ctx.font = '700 22px "Quicksand", serif';
    ctx.fillText(footer, width / 2, height - 58);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeartGeometry() {
  const shape = new THREE.Shape();
  const x = 0;
  const y = 0;
  shape.moveTo(x, y + 0.5);
  shape.bezierCurveTo(x, y + 0.5, x - 0.1, y, x - 0.5, y);
  shape.bezierCurveTo(x - 1.1, y, x - 1.1, y + 0.7, x - 1.1, y + 0.7);
  shape.bezierCurveTo(x - 1.1, y + 1.1, x - 0.6, y + 1.54, x, y + 1.9);
  shape.bezierCurveTo(x + 0.6, y + 1.54, x + 1.1, y + 1.1, x + 1.1, y + 0.7);
  shape.bezierCurveTo(x + 1.1, y + 0.7, x + 1.1, y, x + 0.5, y);
  shape.bezierCurveTo(x + 0.1, y, x, y + 0.5, x, y + 0.5);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: 0.12,
    bevelThickness: 0.12
  });
  geo.center();
  geo.rotateZ(Math.PI);
  return geo;
}

export class CarMuseumGame {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.audio = new MuseumCarAudio();
    this.loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./assets/car-world/draco/');
    this.loader.setDRACOLoader(dracoLoader);

    this.exhibits = [];
    this.interactiveMeshes = [];
    this.collectibles = [];
    this.activeBlossoms = [];
    this.boostTrails = [];
    this.smashProps = [];
    this.ramps = [];
    this.colliders = [];

    this.cameraMode = 'isometric';
    this.camZoom = 1.0;
    this.camYawOrbit = Math.PI * 0.25;
    this.isOrbitDragging = false;
    this.lastPointer = { x: 0, y: 0 };

    // Single Folio-2025 Car (default.glb) + Remote Peer Car
    this.car = {
      group: new THREE.Group(),
      bodyPivot: new THREE.Group(),
      parts: {},
      wheels: [],
      pos: new THREE.Vector3(0, 0, 11),
      vy: 0,
      onGround: true,
      heading: -Math.PI / 2,
      speed: 0,
      steerAngle: 0,
      roll: 0,
      pitch: 0,
      boosting: false,
      braking: false,
      paint: 'orange'
    };

    this.remoteCar = {
      group: new THREE.Group(),
      bodyPivot: new THREE.Group(),
      parts: {},
      wheels: [],
      pos: new THREE.Vector3(0, 0, -44),
      targetPos: new THREE.Vector3(0, 0, -44),
      heading: Math.PI / 2,
      targetHeading: Math.PI / 2,
      speed: 0,
      steerAngle: 0,
      roll: 0,
      pitch: 0,
      boosting: false,
      braking: false,
      paint: 'rose',
      connected: false
    };
    this.remoteMarkerDiamond = null;
    this.remoteMarkerRing = null;
    this.localWayfinder = null;
    this.multiplayer = null;
    this.hasMovedSinceJoin = false;
    this.didPlayReunionChime = false;

    this.wings = {
      rotunda: { label: 'Central Plaza', x: 0, z: 11, heading: -Math.PI / 2 },
      memory: { label: 'Memory Hall', x: 18, z: 0, heading: 0 },
      poetry: { label: 'Poetry Vault', x: -18, z: 0, heading: Math.PI },
      milestones: { label: 'Milestones', x: 0, z: -18, heading: -Math.PI / 2 },
      flowers: { label: 'Flower Court', x: 0, z: 19, heading: Math.PI / 2 }
    };

    this.paintPresets = {
      orange: { color: '#ff6d1f', emissive: '#3a0d00', roughness: 0.28, metalness: 0.3 },
      rose: { color: '#d12450', emissive: '#3b0616', roughness: 0.25, metalness: 0.35 },
      gold: { color: '#dfb16b', emissive: '#2d1c05', roughness: 0.2, metalness: 0.65 },
      white: { color: '#f7f4f0', emissive: '#221c1a', roughness: 0.22, metalness: 0.2 },
      obsidian: { color: '#2b2429', emissive: '#090708', roughness: 0.22, metalness: 0.45 }
    };

    this.keys = {};
    this.joy = { x: 0, y: 0 };
    this.touchBoost = false;
    this.touchBrake = false;

    this.nearbyExhibit = null;
    this.selectedExhibit = null;
    this.heartsCollected = 0;
    this.flowerTriggerCooldown = 0;

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.delta = 0.016;
  }

  async init(container) {
    this.container = container;
    this.setupRendererAndLights();
    await this.loadPalette();
    this.buildFolioMuseumGrounds();
    await this.loadFolioSceneryProps();
    await this.loadFolioCar();
    this.populateExhibits();
    this.populateCollectibles();
    this.setupInputs();
    this.initMultiplayer();

    if (this.callbacks.onReady) {
      this.callbacks.onReady(this.exhibits, this.collectibles.length);
    }

    this.animate();
  }

  setupRendererAndLights() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#211333');
    this.scene.fog = new THREE.FogExp2('#211333', 0.0052);

    // Folio-2025 Twilight-Dusk Sky Dome
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sCtx = skyCanvas.getContext('2d');
    const skyGrad = sCtx.createLinearGradient(0, 0, 0, 256);
    skyGrad.addColorStop(0.0, '#0a1236');
    skyGrad.addColorStop(0.48, '#261445');
    skyGrad.addColorStop(0.75, '#592055');
    skyGrad.addColorStop(1.0, '#1e122d');
    sCtx.fillStyle = skyGrad;
    sCtx.fillRect(0, 0, 4, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(220, 32, 20),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(skyDome);

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.2, 300);
    this.scene.add(this.camera);

    // Matching Folio-2025 Dusk Lighting
    this.scene.add(new THREE.AmbientLight('#ffe0cf', 0.56));
    const hemi = new THREE.HemisphereLight('#ffe0d2', '#1c122a', 0.62);
    hemi.position.set(0, 45, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffdfb8', 0.85);
    this.sunLight.position.set(26, 40, 22);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 120;
    const d = 36;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rim = new THREE.DirectionalLight('#ff79a8', 0.3);
    rim.position.set(-28, 20, -24);
    this.scene.add(rim);

    this.heartGlow = new THREE.PointLight('#ff4d79', 6.5, 22, 1.5);
    this.heartGlow.position.set(0, 3.4, 0);
    this.scene.add(this.heartGlow);
  }

  async loadPalette() {
    const texLoader = new THREE.TextureLoader();
    const loadTex = (url, nearest = false, repeat = false) => new Promise((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          if (nearest) {
            tex.minFilter = THREE.NearestFilter;
            tex.magFilter = THREE.NearestFilter;
            tex.generateMipmaps = false;
          }
          if (repeat) {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });

    [this.paletteTexture, this.slabsTexture] = await Promise.all([
      loadTex('assets/car-world/palette.png', true, false),
      loadTex('assets/car-world/slabs.png', false, true)
    ]);

    this.paletteMaterial = new THREE.MeshStandardMaterial({
      map: this.paletteTexture,
      roughness: 0.54,
      metalness: 0.1
    });
  }

  applyPaletteRecursive(root) {
    root.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const matName = child.material?.name || '';
      if (matName.includes('emissiveOrange')) {
        child.material = new THREE.MeshBasicMaterial({ color: '#ff7733' });
      } else if (matName.includes('emissiveWhite')) {
        child.material = new THREE.MeshBasicMaterial({ color: '#fff3de' });
      } else if (this.paletteTexture) {
        child.material = this.paletteMaterial;
      }
    });
  }

  addSmallLight(x, y, z, color = '#ffc98b', intensity = 3.2, dist = 14) {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 8, 8),
      new THREE.MeshBasicMaterial({ color })
    );
    bulb.position.set(x, y, z);
    this.scene.add(bulb);

    const pl = new THREE.PointLight(color, intensity, dist, 1.55);
    pl.position.set(x, y, z);
    this.scene.add(pl);
  }

  buildFolioMuseumGrounds() {
    // 1. Folio-2025 Playground Ground (Terracotta Soil + Olive Grass + Aqua Shore)
    const gTex = createFolioGroundTexture();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.85, metalness: 0.02 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.wallMat = new THREE.MeshStandardMaterial({
      color: '#291f3d',
      roughness: 0.68,
      metalness: 0.08
    });
    this.wainscotMat = new THREE.MeshStandardMaterial({
      color: '#181126',
      roughness: 0.72,
      metalness: 0.08
    });

    // Warm Folio Stone Slabs material using static/floor/slabs.png
    const makeSlabMat = (rx, rz) => {
      let map = null;
      if (this.slabsTexture) {
        map = this.slabsTexture.clone();
        map.wrapS = THREE.RepeatWrapping;
        map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(rx, rz);
        map.needsUpdate = true;
      }
      return new THREE.MeshStandardMaterial({
        color: '#c99c72',
        map,
        roughness: 0.78,
        metalness: 0.04
      });
    };
    const sandAccentMat = new THREE.MeshStandardMaterial({ color: '#b57b52', roughness: 0.65, metalness: 0.1 });
    const coralMat = new THREE.MeshStandardMaterial({
      color: '#ff6d1f',
      emissive: '#4f1800',
      emissiveIntensity: 0.35,
      roughness: 0.35
    });

    // Stylized Folio Stone-Slab Museum Promenades
    const addPlazaSlab = (w, d, x, z) => {
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.05, d),
        makeSlabMat(Math.max(1, w / 6), Math.max(1, d / 6))
      );
      slab.position.set(x, 0.025, z);
      slab.receiveShadow = true;
      this.scene.add(slab);

      const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 0.03, d + 0.24), sandAccentMat);
      rim.position.set(x, 0.015, z);
      this.scene.add(rim);
    };

    // Central Stone-Slab Plaza + 4 Wing Promenades
    const centerDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(14.8, 15.0, 0.06, 40),
      makeSlabMat(5, 5)
    );
    centerDisc.position.y = 0.03;
    centerDisc.receiveShadow = true;
    this.scene.add(centerDisc);

    const centerBorder = new THREE.Mesh(new THREE.RingGeometry(14.7, 15.2, 48), coralMat);
    centerBorder.rotation.x = -Math.PI / 2;
    centerBorder.position.y = 0.065;
    this.scene.add(centerBorder);

    addPlazaSlab(46, 18, 38, 0);   // East Memory Hall Promenade
    addPlazaSlab(42, 18, -36, 0);  // West Poetry Promenade
    addPlazaSlab(18, 46, 0, -38);  // North Milestones Boulevard
    addPlazaSlab(18, 36, 0, 32);   // South Flower Courtyard

    // Outer Open-World Perimeter Ring (r = 76m)
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(75.5, 76.4, 96),
      new THREE.MeshBasicMaterial({ color: '#ff6d1f', transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.02;
    this.scene.add(outerRing);

    // Centerpiece Pedestal + Floating Heart Sculpture (Folio low-poly stepped plinth)
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.5, 1.25, 12), this.wainscotMat);
    plinth.position.set(0, 0.65, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.scene.add(plinth);
    this.colliders.push({ x: 0, z: 0, r: 2.9 });

    const plinthTrim = new THREE.Mesh(new THREE.CylinderGeometry(2.22, 2.22, 0.14, 12), sandAccentMat);
    plinthTrim.position.y = 1.26;
    this.scene.add(plinthTrim);

    this.centerHeart = new THREE.Mesh(
      createHeartGeometry(),
      new THREE.MeshPhysicalMaterial({
        color: '#ff4777',
        emissive: '#6e0726',
        emissiveIntensity: 0.45,
        roughness: 0.16,
        metalness: 0.25,
        clearcoat: 1.0
      })
    );
    this.centerHeart.position.set(0, 3.25, 0);
    this.centerHeart.scale.setScalar(1.22);
    this.centerHeart.castShadow = true;
    this.scene.add(this.centerHeart);

    this.orbitRingA = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.04, 10, 48), sandAccentMat);
    this.orbitRingA.position.set(0, 3.25, 0);
    this.scene.add(this.orbitRingA);

    this.orbitRingB = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.03, 10, 48), coralMat);
    this.orbitRingB.position.set(0, 3.25, 0);
    this.scene.add(this.orbitRingB);

    // 4 Open-Air Folio-Style Zone Gateways
    const addZoneGate = (x, z, ry, label, sub) => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = ry;

      const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), coralMat);
      pillarL.position.set(-5.0, 2.7, 0);
      pillarL.castShadow = true;
      group.add(pillarL);
      const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), coralMat);
      pillarR.position.set(5.0, 2.7, 0);
      pillarR.castShadow = true;
      group.add(pillarR);

      const cos = Math.cos(ry);
      const sin = Math.sin(ry);
      this.colliders.push({ x: x + (-5.0 * cos), z: z - (-5.0 * sin), r: 0.65 });
      this.colliders.push({ x: x + (5.0 * cos), z: z - (5.0 * sin), r: 0.65 });

      const beam = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.35, 0.5), sandAccentMat);
      beam.position.set(0, 5.4, 0);
      group.add(beam);

      const signTex = createPlacardTexture({
        eyebrow: sub,
        title: label,
        width: 760,
        height: 220
      });
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(6.6, 1.7),
        new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide })
      );
      sign.position.set(0, 4.7, 0);
      group.add(sign);

      this.scene.add(group);
    };

    addZoneGate(15.5, 0, -Math.PI / 2, 'Memory Portrait Hall', 'East Promenade · 12 Framed Photos');
    addZoneGate(-15.5, 0, Math.PI / 2, 'The Poetry Vault', 'West Promenade · Hindi · Gujarati · English');
    addZoneGate(0, -15.5, 0, 'Milestone Boulevard', 'North Boulevard · Since April 24, 2018');
    addZoneGate(0, 15.5, Math.PI, 'Flower Courtyard', 'South Garden · Blossoms & Fountain');

    // North Stunt Ramp at (0, -64) facing North (-Z)
    const rLen = 9.5;
    const rW = 6.4;
    const rH = 2.1;
    const shape = new THREE.Shape();
    shape.moveTo(-rLen / 2, 0);
    shape.lineTo(rLen / 2, 0);
    shape.lineTo(rLen / 2, rH);
    shape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(shape, { depth: rW, bevelEnabled: false });
    rGeo.center();
    rGeo.rotateY(Math.PI / 2);
    const ramp = new THREE.Mesh(rGeo, this.wallMat);
    ramp.position.set(0, rH / 2, -64);
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    this.scene.add(ramp);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(rW * 0.55, 0.06, rLen * 0.96), coralMat);
    stripe.position.set(0, rH * 0.5 + 0.04, -64);
    stripe.rotation.x = Math.atan2(rH, rLen);
    this.scene.add(stripe);
    this.ramps.push({ x: 0, z: -64, w: rW, len: rLen, h: rH, dirZ: -1 });

    // Twilight Fireflies
    const count = 340;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 145;
      pos[i * 3 + 1] = 0.5 + Math.random() * 5.0;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 145;
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.fireflies = new THREE.Points(fGeo, new THREE.PointsMaterial({
      color: '#ffcf9e',
      size: 0.14,
      transparent: true,
      opacity: 0.72
    }));
    this.scene.add(this.fireflies);
  }

  async loadFolioSceneryProps() {
    const loadOpt = (path) => new Promise((resolve) => {
      this.loader.load(path, resolve, undefined, () => resolve(null));
    });

    const [treeGltf, poleGltf, benchGltf, fenceGltf, crateGltf, brickGltf] = await Promise.all([
      loadOpt('assets/car-world/cherryTreesVisual.glb'),
      loadOpt('assets/car-world/poleLights.glb'),
      loadOpt('assets/car-world/benches.glb'),
      loadOpt('assets/car-world/fences.glb'),
      loadOpt('assets/car-world/explosiveCrates.glb'),
      loadOpt('assets/car-world/bricks.glb')
    ]);

    const groundZeroTemplate = (obj) => {
      const t = obj.clone(true);
      t.position.set(0, 0, 0);
      t.rotation.set(0, 0, 0);
      this.applyPaletteRecursive(t);
      t.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(t);
      const center = box.getCenter(new THREE.Vector3());
      const wrapper = new THREE.Group();
      t.position.set(-center.x, -box.min.y, -center.z);
      wrapper.add(t);
      return { wrapper, height: box.max.y - box.min.y };
    };

    // Cherry Trees from folio-2025 around diagonal park grounds & South Flower Garden
    if (treeGltf) {
      const spots = [
        [22, -20], [42, -24], [58, -18], [22, 20], [44, 24], [60, 18],
        [-22, -20], [-42, -24], [-56, -18], [-22, 20], [-42, 24], [-56, 18],
        [-14, -36], [14, -36], [-16, 36], [16, 36]
      ];
      spots.forEach(([x, z]) => {
        const g = treeGltf.scene.clone(true);
        g.traverse((c) => {
          if (!c.isMesh) return;
          c.castShadow = true;
          c.receiveShadow = true;
          if (/leaves/i.test(c.name)) {
            c.material = new THREE.MeshStandardMaterial({ color: '#ff85ab', roughness: 0.72 });
          } else if (this.paletteTexture) {
            c.material = this.paletteMaterial;
          }
        });
        g.position.set(x, 0, z);
        g.rotation.y = Math.random() * Math.PI * 2;
        this.scene.add(g);
        this.colliders.push({ x, z, r: 0.9 });
      });
    }

    // Folio-2025 Pole Lights along museum avenues
    if (poleGltf && poleGltf.scene.children.length > 0) {
      const { wrapper: poleTpl } = groundZeroTemplate(poleGltf.scene.children[0]);
      const poleSpots = [
        [18, -11, true], [42, -11, true], [18, 11, false], [42, 11, true],
        [-18, -11, false], [-42, -11, true], [-18, 11, true], [-42, 11, false],
        [-11, -24, true], [11, -44, true], [-11, 24, false], [11, 40, true]
      ];
      poleSpots.forEach(([x, z, lit]) => {
        const p = poleTpl.clone(true);
        p.position.set(x, 0, z);
        this.scene.add(p);
        this.colliders.push({ x, z, r: 0.45 });
        if (lit) this.addSmallLight(x, 3.6, z, '#ffd3a1', 3.8, 18);
      });
    }

    const addDynamicProp = (tpl, x, yOffset, z, radius, ry = 0) => {
      const p = tpl.clone(true);
      p.position.set(x, yOffset, z);
      p.rotation.y = ry;
      this.scene.add(p);
      this.smashProps.push({
        mesh: p,
        homePos: new THREE.Vector3(x, yOffset, z),
        homeRotY: ry,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        r: radius,
        restTimer: 0
      });
    };

    // Smashable Benches
    if (benchGltf && benchGltf.scene.children.length > 0) {
      const { wrapper: benchTpl } = groundZeroTemplate(benchGltf.scene.children[0]);
      [[10, -10, Math.PI * 0.25], [-10, -10, -Math.PI * 0.25], [10, 10, -Math.PI * 0.25], [-10, 10, Math.PI * 0.25], [-11, 34, Math.PI / 2], [11, 34, -Math.PI / 2]]
        .forEach(([x, z, ry]) => addDynamicProp(benchTpl, x, 0, z, 1.05, ry));
    }

    // Smashable Fences
    if (fenceGltf && fenceGltf.scene.children.length > 0) {
      const { wrapper: fenceTpl } = groundZeroTemplate(fenceGltf.scene.children[0]);
      [[-24, 28], [-20, 28], [24, 28], [28, 28], [26, -26], [-26, -26]]
        .forEach(([x, z]) => addDynamicProp(fenceTpl, x, 0, z, 0.9, 0));
    }

    // Smashable Crate Pyramids in outer play zones
    if (crateGltf && crateGltf.scene.children.length > 0) {
      const { wrapper: crateTpl, height: ch } = groundZeroTemplate(crateGltf.scene.children[0]);
      const step = Math.max(0.9, ch);
      [[30, 32], [-32, -30]].forEach(([cx, cz]) => {
        for (let row = 0; row < 2; row++) {
          const count = 2 - row;
          for (let i = 0; i < count; i++) {
            addDynamicProp(crateTpl, cx + (i - (count - 1) / 2) * 1.15, row * step, cz, 0.7);
          }
        }
      });
    }

    // Smashable Brick Stacks near North Stunt Ramp
    if (brickGltf && brickGltf.scene.children.length > 0) {
      const { wrapper: brickTpl, height: bh } = groundZeroTemplate(brickGltf.scene.children[0]);
      const step = Math.max(0.65, bh);
      [[-8, -56], [8, -56]].forEach(([bx, bz]) => {
        for (let r = 0; r < 2; r++) {
          for (let i = 0; i < 2 - r; i++) {
            addDynamicProp(brickTpl, bx + (i - (1 - r) / 2) * 0.95, r * step, bz, 0.55);
          }
        }
      });
    }
  }

  buildCarRig(carObj, sceneClone, withHeadlights = false) {
    while (carObj.group.children.length) {
      carObj.group.remove(carObj.group.children[0]);
    }
    carObj.bodyPivot = new THREE.Group();
    carObj.group.add(carObj.bodyPivot);
    carObj.parts = {};
    carObj.wheels = [];

    const parts = {};
    const names = [
      'bodyPainted', 'chassis', 'blinkerLeft', 'blinkerRight',
      'stopLights', 'backLights', 'wheelContainer'
    ];
    sceneClone.traverse((child) => {
      for (const n of names) {
        if (child.name.match(new RegExp(`^${n}`, 'i'))) {
          parts[n] = child;
        }
      }
    });
    carObj.parts = parts;

    const applyPalette = (obj) => {
      if (!obj) return;
      obj.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          if (this.paletteTexture) c.material = this.paletteMaterial;
        }
      });
    };

    if (parts.chassis) {
      parts.chassis.position.set(0, 0.72, 0);
      applyPalette(parts.chassis);
      carObj.bodyPivot.add(parts.chassis);
    } else {
      applyPalette(sceneClone);
      carObj.bodyPivot.add(sceneClone);
    }

    if (parts.stopLights) parts.stopLights.visible = false;
    if (parts.backLights) parts.backLights.visible = false;

    if (parts.wheelContainer && parts.chassis) {
      applyPalette(parts.wheelContainer);
      const wheelPositions = [
        new THREE.Vector3(0.90, -0.35, 0.75),
        new THREE.Vector3(0.90, -0.35, -0.75),
        new THREE.Vector3(-0.90, -0.35, 0.75),
        new THREE.Vector3(-0.90, -0.35, -0.75)
      ];
      for (let i = 0; i < 4; i++) {
        const wGroup = parts.wheelContainer.clone(true);
        let cylinder = null;
        let painted = null;
        wGroup.traverse((c) => {
          if (c.name.match(/^wheelCylinder/i)) cylinder = c;
          if (c.name.match(/^wheelPainted/i)) painted = c;
        });
        if (cylinder) cylinder.position.set(0, 0, 0);
        wGroup.position.copy(wheelPositions[i]);
        if (i === 0 || i === 2) wGroup.rotation.y = Math.PI;
        parts.chassis.add(wGroup);
        carObj.wheels.push({ container: wGroup, cylinder, painted, index: i });
      }
    }

    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 24),
      new THREE.MeshBasicMaterial({ color: '#090612', transparent: true, opacity: 0.44 })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.04;
    shadowDisc.scale.set(1.25, 0.78, 1);
    carObj.group.add(shadowDisc);

    if (withHeadlights) {
      [-0.55, 0.55].forEach((zOff) => {
        const spot = new THREE.SpotLight('#ffdfb8', 9.5, 24, Math.PI / 5, 0.6, 1.5);
        spot.position.set(1.35, 0.85, zOff);
        spot.target.position.set(12, 0.15, zOff);
        carObj.group.add(spot);
        carObj.group.add(spot.target);
      });
    }

    carObj.group.position.copy(carObj.pos);
    this.scene.add(carObj.group);
    this.setCarPaint(carObj.paint, carObj);
  }

  async loadFolioCar() {
    const gltf = await new Promise((resolve, reject) => {
      this.loader.load('assets/car-world/default.glb', resolve, undefined, reject);
    });

    this.buildCarRig(this.car, gltf.scene.clone(true), true);
    this.buildCarRig(this.remoteCar, gltf.scene.clone(true), false);
    this.remoteCar.group.visible = false;

    // 3D Beacon Marker floating above the 2nd car
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.46, 0),
      new THREE.MeshBasicMaterial({ color: '#ff366c' })
    );
    diamond.position.set(0, 3.1, 0);
    this.remoteCar.group.add(diamond);
    this.remoteMarkerDiamond = diamond;

    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(2.15, 2.5, 32),
      new THREE.MeshBasicMaterial({ color: '#ff366c', side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 0.075;
    this.remoteCar.group.add(beaconRing);
    this.remoteMarkerRing = beaconRing;

    // 3D Ground Compass Arrow pointing from your car directly toward the 2nd car
    const wayfinder = new THREE.Group();
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#ff366c', side: THREE.DoubleSide });
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.1, 4), arrowMat);
    tip.rotation.z = -Math.PI / 2; // points toward +X
    tip.position.set(0.45, 0, 0);
    wayfinder.add(tip);

    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.24), new THREE.MeshBasicMaterial({ color: '#ffb870' }));
    stem.position.set(-0.35, 0, 0);
    wayfinder.add(stem);

    wayfinder.visible = false;
    this.scene.add(wayfinder);
    this.localWayfinder = wayfinder;
  }

  setCarPaint(presetKey = 'orange', targetCar = this.car) {
    targetCar.paint = presetKey;
    const p = this.paintPresets[presetKey] || this.paintPresets.orange;
    const mat = new THREE.MeshPhysicalMaterial({
      color: p.color,
      emissive: p.emissive,
      roughness: p.roughness,
      metalness: p.metalness,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12
    });
    if (targetCar.parts.bodyPainted) targetCar.parts.bodyPainted.material = mat;
    targetCar.wheels.forEach((w) => {
      if (w.painted) w.painted.material = mat;
    });
    if (targetCar === this.car) this.pushNetworkState(true);
  }

  pushNetworkState(force = false) {
    if (!this.multiplayer) return;
    this.multiplayer.broadcastState({
      x: this.car.pos.x,
      y: this.car.pos.y,
      z: this.car.pos.z,
      heading: this.car.heading,
      speed: this.car.speed,
      steerAngle: this.car.steerAngle,
      paint: this.car.paint,
      boosting: this.car.boosting,
      braking: this.car.braking
    }, force);
  }

  placeOnOppositeSide(peer) {
    const px = peer.x || 0;
    const pz = peer.z || 11;
    let sx = 0;
    let sz = -44;
    let heading = Math.PI / 2;

    if (Math.abs(px) > Math.abs(pz)) {
      sx = px > 0 ? -42 : 42;
      sz = 0;
      heading = px > 0 ? 0 : Math.PI;
    } else if (pz < -5) {
      sx = 0;
      sz = 14;
      heading = -Math.PI / 2;
    } else {
      sx = 0;
      sz = -44;
      heading = Math.PI / 2;
    }

    this.car.pos.set(sx, 0, sz);
    this.car.vy = 0;
    this.car.speed = 0;
    this.car.heading = heading;
  }

  initMultiplayer() {
    this.multiplayer = new MuseumMultiplayer({
      onPeerJoin: (peer, iAmSecondCar) => {
        if (iAmSecondCar && !this.hasMovedSinceJoin) {
          this.placeOnOppositeSide(peer);
          if (peer.paint === this.car.paint) {
            this.setCarPaint(peer.paint === 'orange' ? 'rose' : 'orange', this.car);
            if (this.callbacks.onLocalPaintAuto) this.callbacks.onLocalPaintAuto(this.car.paint);
          }
          this.pushNetworkState(true);
        }
        this.remoteCar.connected = true;
        this.remoteCar.pos.set(peer.x, peer.y || 0, peer.z);
        this.remoteCar.targetPos.copy(this.remoteCar.pos);
        this.remoteCar.heading = peer.heading || 0;
        this.remoteCar.targetHeading = this.remoteCar.heading;
        this.remoteCar.group.visible = true;
        this.setCarPaint(peer.paint || 'rose', this.remoteCar);
        this.didPlayReunionChime = false;
        this.audio.playChime(783.99);

        const dist = Math.round(Math.hypot(this.car.pos.x - peer.x, this.car.pos.z - peer.z));
        if (this.callbacks.onPeerJoin) this.callbacks.onPeerJoin(dist);
      },
      onPeerState: (peer) => {
        this.remoteCar.targetPos.set(peer.x, peer.y || 0, peer.z);
        this.remoteCar.targetHeading = peer.heading;
        this.remoteCar.speed = peer.speed || 0;
        this.remoteCar.steerAngle = peer.steerAngle || 0;
        this.remoteCar.boosting = !!peer.boosting;
        this.remoteCar.braking = !!peer.braking;
        if (peer.paint && peer.paint !== this.remoteCar.paint) {
          this.setCarPaint(peer.paint, this.remoteCar);
        }
      },
      onPeerLeave: () => {
        this.remoteCar.connected = false;
        this.remoteCar.group.visible = false;
        if (this.localWayfinder) this.localWayfinder.visible = false;
        if (this.callbacks.onPeerLeave) this.callbacks.onPeerLeave();
      },
      onPeerHorn: () => {
        this.audio.playHorn();
      }
    });

    this.multiplayer.start({
      x: this.car.pos.x,
      y: this.car.pos.y,
      z: this.car.pos.z,
      heading: this.car.heading,
      speed: this.car.speed,
      steerAngle: this.car.steerAngle,
      paint: this.car.paint,
      boosting: this.car.boosting,
      braking: this.car.braking
    });
  }

  populateExhibits() {
    const texLoader = new THREE.TextureLoader();
    const trimMat = new THREE.MeshStandardMaterial({ color: '#ffb870', roughness: 0.35, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1b142b', roughness: 0.62 });

    /* ── 1. East Promenade: Memory Portrait Hall (12 Freestanding Folio Billboards) ── */
    const curatedPhotos = [
      { src: 'assets/images/memories/hero.jpg', title: 'Where Our Eyes First Met', date: 'Frame · I', caption: 'Every detail of this moment still feels vivid and warm.' },
      { src: 'assets/images/memories/about.jpg', title: 'A Quiet Forever', date: 'Frame · II', caption: 'No noise, no rush—just your smile and the feeling of home.' },
      { src: 'assets/images/memories/photo01.jpg', title: 'Golden Afternoon', date: 'Memory · 01', caption: 'Sunlight catching the warmth in your eyes.' },
      { src: 'assets/images/memories/photo02.jpg', title: 'Unscripted Laughter', date: 'Memory · 02', caption: 'The moments between poses are always my favorite.' },
      { src: 'assets/images/memories/photo03.jpg', title: 'Side by Side', date: 'Memory · 03', caption: 'Walking together makes every street feel cinematic.' },
      { src: 'assets/images/memories/photo04.jpg', title: 'Soft Echoes', date: 'Memory · 04', caption: 'A photograph that sounds like laughter whenever I look at it.' },
      { src: 'assets/images/memories/photo05.jpg', title: 'Pure Grace', date: 'Memory · 05', caption: 'My favorite work of art in any room.' },
      { src: 'assets/images/memories/photo06.jpg', title: 'Held in Time', date: 'Memory · 06', caption: 'If I could freeze one afternoon, it would look just like this.' },
      { src: 'assets/images/memories/photo07.jpg', title: 'Summer Glow', date: 'Memory · 07', caption: 'Warmth that stays long after the day ends.' },
      { src: 'assets/images/memories/photo08.jpg', title: 'Just Us', date: 'Memory · 08', caption: 'Everything feels lighter when you are right beside me.' },
      { src: 'assets/images/memories/photo09.jpg', title: 'Timeless Frame', date: 'Memory · 09', caption: 'Captured forever in our drive-through museum.' },
      { src: 'assets/images/memories/photo10.jpg', title: 'Sweetest Chapter', date: 'Memory · 10', caption: 'Two souls, one rhythm, infinite stories ahead.' }
    ];

    const half = Math.ceil(curatedPhotos.length / 2);
    curatedPhotos.forEach((item, idx) => {
      const isNorth = idx < half;
      const slot = isNorth ? idx : idx - half;
      const x = 21 + slot * 7.0;
      const z = isNorth ? -8.8 : 8.8;
      const ry = isNorth ? 0 : Math.PI;

      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = ry;

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.55, 1.25), this.wainscotMat);
      plinth.position.y = 0.275;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      group.add(plinth);

      const board = new THREE.Mesh(new THREE.BoxGeometry(3.5, 4.4, 0.36), this.wallMat);
      board.position.y = 2.55;
      board.castShadow = true;
      board.receiveShadow = true;
      group.add(board);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.15, 3.85, 0.14), trimMat);
      frame.position.set(0, 2.7, 0.18);
      group.add(frame);

      const artMat = new THREE.MeshStandardMaterial({ color: '#1d142b', roughness: 0.42 });
      texLoader.load(item.src, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        artMat.map = t;
        artMat.color.set('#ffffff');
        artMat.needsUpdate = true;
      });
      const artMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 3.45), artMat);
      artMesh.position.set(0, 2.7, 0.27);
      group.add(artMesh);

      this.scene.add(group);
      this.colliders.push({ x, z, r: 1.85 });
      this.addSmallLight(x, 4.9, z + (isNorth ? 0.9 : -0.9), '#ffd4a3', 2.8, 11);

      const padZ = isNorth ? -5.6 : 5.6;
      const exhibit = {
        id: `photo-${idx}`,
        wing: 'Memory Hall',
        type: 'Photograph',
        title: item.title,
        subtitle: item.date,
        body: item.caption,
        image: item.src,
        padPos: new THREE.Vector3(x, 0, padZ)
      };
      this.addInteractivePad(exhibit, [artMesh, frame]);
    });

    /* ── 2. West Promenade: Poetry Vault (8 Illuminated Stands) ── */
    const letters = (typeof lettersData !== 'undefined' && Array.isArray(lettersData))
      ? [lettersData[0], lettersData[1], lettersData[10], lettersData[25], lettersData[27], lettersData[35], lettersData[50], lettersData[74]].filter(Boolean)
      : [{ language: 'English', greeting: 'MY EVERYTHING,', content: 'You are the poetry I want to write for the rest of my life.', date: 'Forever' }];

    letters.forEach((ltr, idx) => {
      const side = idx < 4 ? -1 : 1;
      const slot = idx % 4;
      const x = -22 - slot * 9.0;
      const z = side * 7.2;
      const ry = side < 0 ? 0 : Math.PI;

      const stand = new THREE.Group();
      stand.position.set(x, 0, z);
      stand.rotation.y = ry;

      const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.3), darkMat);
      base.position.y = 0.45;
      base.castShadow = true;
      stand.add(base);

      const poemTex = createPlacardTexture({
        eyebrow: `${ltr.language} · ${ltr.date}`,
        title: ltr.greeting,
        body: ltr.content,
        footer: '— Rishi to Bakudi',
        width: 640,
        height: 800
      });
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 2.9, 0.16),
        [trimMat, trimMat, trimMat, trimMat, new THREE.MeshBasicMaterial({ map: poemTex }), trimMat]
      );
      slab.position.y = 2.45;
      slab.castShadow = true;
      stand.add(slab);

      this.scene.add(stand);
      this.colliders.push({ x, z, r: 1.65 });
      this.addSmallLight(x, 4.15, z + (side < 0 ? 0.55 : -0.55), '#ff9ebb', 2.6, 11);

      const exhibit = {
        id: `poem-${idx}`,
        wing: 'Poetry Vault',
        type: `${ltr.language} Shayari`,
        title: ltr.greeting.replace(/,$/, ''),
        subtitle: ltr.date,
        body: ltr.content,
        padPos: new THREE.Vector3(x, 0, side < 0 ? -3.8 : 3.8)
      };
      this.addInteractivePad(exhibit, [slab, base]);
    });

    /* ── 3. North Boulevard: Milestone Steles (5 Exhibits) ── */
    const milestones = [
      { date: 'April 24, 2018', title: 'The Birthday Spark', body: '6th standard, 11 years old—the very day our paths crossed for the first time on her birthday.' },
      { date: '2020 – 2023', title: 'The Silent Distance', body: 'Different schools and quiet years apart, while fate waited patiently for the right season.' },
      { date: 'March 2026', title: 'Hackathon & First Hug', body: 'Seeing her felt like meeting the one made for me—first hug, and a lift kiss I will cherish forever.' },
      { date: 'July 14, 2026', title: 'Became Mine Forever', body: 'The day we officially promised our hearts to each other—our true Day One.' },
      { date: 'Today & Beyond', title: 'An Unfinished Museum', body: 'Every drive through life together adds another wing and another forever memory.' }
    ];

    milestones.forEach((ms, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const x = side * 6.8;
      const z = -22 - idx * 8.2;
      const ry = side < 0 ? Math.PI * 0.25 : -Math.PI * 0.25;

      const stele = new THREE.Group();
      stele.position.set(x, 0, z);
      stele.rotation.y = ry;

      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.7, 12), darkMat);
      base.position.y = 0.35;
      base.castShadow = true;
      stele.add(base);

      const tex = createPlacardTexture({
        eyebrow: `Chapter 0${idx + 1} · ${ms.date}`,
        title: ms.title,
        body: ms.body,
        footer: 'BAKUDI NI STORY',
        width: 640,
        height: 800
      });
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 2.9, 0.16),
        [trimMat, trimMat, trimMat, trimMat, new THREE.MeshBasicMaterial({ map: tex }), trimMat]
      );
      slab.position.y = 2.2;
      slab.castShadow = true;
      stele.add(slab);

      this.scene.add(stele);
      this.colliders.push({ x, z, r: 1.6 });
      this.addSmallLight(x * 0.78, 4.05, z, '#ffd09b', 2.6, 11);

      const exhibit = {
        id: `milestone-${idx}`,
        wing: 'Milestone Boulevard',
        type: 'Story Milestone',
        title: ms.title,
        subtitle: ms.date,
        body: ms.body,
        padPos: new THREE.Vector3(side * 3.0, 0, z)
      };
      this.addInteractivePad(exhibit, [slab]);
    });

    /* ── 4. South Garden: Flower Courtyard (6 Pedestals + Fountain Pad) ── */
    const flowers = [
      { file: 'rose.webp', name: 'Crimson Rose', note: 'For every heartbeat that belongs to you.' },
      { file: 'peony.webp', name: 'Blush Peony', note: 'Softness, warmth, and endless affection.' },
      { file: 'tulip.webp', name: 'Spring Tulip', note: 'A promise that blooms fresh every morning.' },
      { file: 'lily.webp', name: 'Pure Lily', note: 'Graceful, radiant, and unforgettable.' },
      { file: 'sunflower.webp', name: 'Golden Sunflower', note: 'Always turning toward your light.' },
      { file: 'orchid.webp', name: 'Velvet Orchid', note: 'Rare, delicate, and treasured forever.' }
    ];

    flowers.forEach((fl, idx) => {
      const col = idx % 2 === 0 ? -6.8 : 6.8;
      const row = 22 + Math.floor(idx / 2) * 8.5;

      const ped = new THREE.Group();
      ped.position.set(col, 0, row);

      const pBase = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 1.0, 12), darkMat);
      pBase.position.y = 0.5;
      pBase.castShadow = true;
      ped.add(pBase);

      const flMat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, alphaTest: 0.1 });
      texLoader.load(`assets/flower/${fl.file}`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        flMat.map = t;
        flMat.needsUpdate = true;
      });
      const flCard = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), flMat);
      flCard.position.y = 2.25;
      ped.add(flCard);

      this.scene.add(ped);
      this.colliders.push({ x: col, z: row, r: 1.35 });
      this.addSmallLight(col, 3.5, row, '#ff9eb8', 2.5, 10);

      const exhibit = {
        id: `flower-${idx}`,
        wing: 'Flower Courtyard',
        type: 'Living Blossom',
        title: fl.name,
        subtitle: '100 Flowers Collection',
        body: fl.note,
        image: `assets/flower/${fl.file}`,
        padPos: new THREE.Vector3(col * 0.45, 0, row),
        spinMesh: flCard
      };
      this.addInteractivePad(exhibit, [flCard, pBase]);
    });

    const fountainRing = new THREE.Mesh(
      new THREE.RingGeometry(2.7, 3.25, 40),
      new THREE.MeshBasicMaterial({ color: '#ff6d1f', side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
    );
    fountainRing.rotation.x = -Math.PI / 2;
    fountainRing.position.set(0, 0.065, 36);
    this.scene.add(fountainRing);
  }

  addInteractivePad(exhibit, meshes) {
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(1.05, 1.38, 28),
      new THREE.MeshBasicMaterial({ color: '#ff6d1f', side: THREE.DoubleSide, transparent: true, opacity: 0.5 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(exhibit.padPos.x, 0.065, exhibit.padPos.z);
    this.scene.add(pad);
    exhibit.padMesh = pad;

    meshes.forEach((m) => {
      m.userData.exhibit = exhibit;
      this.interactiveMeshes.push(m);
    });
    this.exhibits.push(exhibit);
  }

  populateCollectibles() {
    const heartGeo = createHeartGeometry();
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#ff366c',
      emissive: '#780929',
      emissiveIntensity: 0.5,
      roughness: 0.15,
      metalness: 0.3,
      clearcoat: 1.0
    });

    const spots = [
      [8, 1.15, -8], [-8, 1.15, -8], [8, 1.15, 8], [-8, 1.15, 8],
      [28, 1.15, 0], [45, 1.15, 0], [56, 1.15, 0],
      [-28, 1.15, 0], [-45, 1.15, 0],
      [0, 1.15, -34], [0, 2.7, -70],
      [0, 1.15, 28]
    ];

    spots.forEach(([x, y, z], i) => {
      const m = new THREE.Mesh(heartGeo, mat);
      m.position.set(x, y, z);
      m.scale.setScalar(0.5);
      m.castShadow = true;
      this.scene.add(m);
      this.collectibles.push({ mesh: m, x, y, z, collected: false, phase: i * 0.7 });
    });
  }

  spawnBlossomShower(cx, cz) {
    this.audio.playChime(659.25);
    const geo = new THREE.PlaneGeometry(0.4, 0.4);
    const colors = [0xff6d1f, 0xff4777, 0xffb7c5, 0xffcf8b];
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
      );
      m.position.set(cx + (Math.random() - 0.5) * 9, 4.5 + Math.random() * 3, cz + (Math.random() - 0.5) * 9);
      m.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      this.scene.add(m);
      this.activeBlossoms.push({
        mesh: m,
        vy: -(0.03 + Math.random() * 0.03),
        vx: (Math.random() - 0.5) * 0.04,
        rot: (Math.random() - 0.5) * 0.08,
        life: 5.5
      });
    }
  }

  setupInputs() {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'KeyE' && this.nearbyExhibit && !this.selectedExhibit) {
        this.openExhibit(this.nearbyExhibit);
      }
      if (e.code === 'KeyH') {
        this.audio.playHorn();
        if (this.multiplayer) this.multiplayer.sendHorn();
      }
      if (e.code === 'KeyC') this.toggleCameraMode();
      if (e.code === 'KeyR') this.respawnCar();
      if (e.code === 'Escape' && this.selectedExhibit) this.closeExhibit();
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    const dom = this.renderer.domElement;
    dom.addEventListener('wheel', (e) => {
      this.camZoom = Math.max(0.65, Math.min(1.65, this.camZoom + e.deltaY * 0.0008));
    }, { passive: true });

    let dragDist = 0;
    dom.addEventListener('pointerdown', (e) => {
      this.isOrbitDragging = true;
      dragDist = 0;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isOrbitDragging) return;
      const dx = e.clientX - this.lastPointer.x;
      dragDist += Math.abs(dx);
      this.lastPointer = { x: e.clientX, y: e.clientY };
      if (this.cameraMode === 'isometric') this.camYawOrbit -= dx * 0.005;
    });

    window.addEventListener('pointerup', (e) => {
      const clicked = this.isOrbitDragging && dragDist < 6;
      this.isOrbitDragging = false;
      if (clicked && e.target === dom) {
        this.pointerNDC = new THREE.Vector2(
          (e.clientX / window.innerWidth) * 2 - 1,
          -(e.clientY / window.innerHeight) * 2 + 1
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(this.pointerNDC, this.camera);
        const hits = raycaster.intersectObjects(this.interactiveMeshes, false);
        if (hits.length > 0 && hits[0].object.userData.exhibit) {
          this.openExhibit(hits[0].object.userData.exhibit);
        }
      }
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  setJoystick(x, y) {
    this.joy.x = x;
    this.joy.y = y;
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'isometric' ? 'chase' : 'isometric';
    if (this.callbacks.onCameraMode) this.callbacks.onCameraMode(this.cameraMode);
    return this.cameraMode;
  }

  respawnCar() {
    this.car.pos.set(0, 0, 11);
    this.car.vy = 0;
    this.car.speed = 0;
    this.car.heading = -Math.PI / 2;
    this.pushNetworkState(true);
  }

  teleportToWing(key) {
    const w = this.wings[key];
    if (!w) return;
    this.closeExhibit();
    this.car.pos.set(w.x, 0, w.z);
    this.car.vy = 0;
    this.car.heading = w.heading;
    this.car.speed = 0;
    this.hasMovedSinceJoin = true;
    this.pushNetworkState(true);
  }

  openExhibit(ex) {
    this.selectedExhibit = ex;
    this.car.speed = 0;
    this.audio.playChime(523.25);
    if (this.callbacks.onOpenExhibit) {
      this.callbacks.onOpenExhibit(ex, this.exhibits.indexOf(ex), this.exhibits.length);
    }
  }

  stepExhibit(dir) {
    if (!this.exhibits.length) return;
    const i = this.selectedExhibit ? this.exhibits.indexOf(this.selectedExhibit) : -1;
    const next = this.exhibits[(i + dir + this.exhibits.length) % this.exhibits.length];
    this.openExhibit(next);
  }

  closeExhibit() {
    this.selectedExhibit = null;
    if (this.callbacks.onCloseExhibit) this.callbacks.onCloseExhibit();
  }

  getFloorHeightAt(x, z) {
    let maxH = 0;
    let slopePitch = 0;
    for (const r of this.ramps) {
      if (Math.abs(x - r.x) <= r.w * 0.5 && Math.abs(z - r.z) <= r.len * 0.5) {
        const relZ = (z - r.z) * r.dirZ;
        const t = Math.max(0, Math.min(1, (relZ + r.len * 0.5) / r.len));
        const h = t * r.h;
        if (h > maxH) {
          maxH = h;
          const align = Math.sin(this.car.heading) * r.dirZ;
          slopePitch = Math.atan2(r.h, r.len) * align;
        }
      }
    }
    return { groundY: maxH, slopePitch };
  }

  resolveCollisions() {
    const p = this.car.pos;
    for (const c of this.colliders) {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const dist = Math.hypot(dx, dz);
      const minD = c.r + 1.1;
      if (dist < minD && dist > 0.001) {
        const push = minD - dist;
        p.x += (dx / dist) * push;
        p.z += (dz / dist) * push;
        this.car.speed *= 0.45;
      }
    }

    // Soft Car-to-Car Bumper Collision when Partner Car is Connected
    if (this.remoteCar.connected) {
      const dx = p.x - this.remoteCar.pos.x;
      const dz = p.z - this.remoteCar.pos.z;
      const dist = Math.hypot(dx, dz);
      const minD = 2.45;
      if (dist < minD && dist > 0.001 && Math.abs(p.y - this.remoteCar.pos.y) < 1.5) {
        const push = (minD - dist) * 0.7;
        p.x += (dx / dist) * push;
        p.z += (dz / dist) * push;
        this.car.speed *= 0.55;
      }
    }

    const maxRadius = 74.5;
    const distC = Math.hypot(p.x, p.z);
    if (distC > maxRadius) {
      const ratio = maxRadius / distC;
      p.x *= ratio;
      p.z *= ratio;
      this.car.speed *= 0.75;
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());

    this.delta = Math.min(this.clock.getDelta(), 1 / 30);
    this.elapsed += this.delta;

    let throttle = 0;
    let steer = 0;
    if (!this.selectedExhibit) {
      if (this.keys['KeyW'] || this.keys['ArrowUp']) throttle += 1;
      if (this.keys['KeyS'] || this.keys['ArrowDown']) throttle -= 1;
      if (this.keys['KeyA'] || this.keys['ArrowLeft']) steer += 1;
      if (this.keys['KeyD'] || this.keys['ArrowRight']) steer -= 1;
      if (Math.abs(this.joy.y) > 0.08) throttle = -this.joy.y;
      if (Math.abs(this.joy.x) > 0.08) steer = -this.joy.x;
    }

    if (Math.abs(throttle) > 0.08) this.hasMovedSinceJoin = true;
    this.car.boosting = !!(this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.touchBoost) && Math.abs(throttle) > 0.1;
    this.car.braking = !!(this.keys['Space'] || this.touchBrake);

    const maxSpeed = this.car.boosting ? 25 : 15;
    const accel = this.car.boosting ? 34 : 20;

    if (this.car.braking) {
      this.car.speed *= Math.exp(-8.5 * this.delta);
    } else if (Math.abs(throttle) > 0.05) {
      this.car.speed += throttle * accel * this.delta;
    } else {
      this.car.speed *= Math.exp(-3.1 * this.delta);
    }

    this.car.speed = Math.max(-9, Math.min(maxSpeed, this.car.speed));
    if (Math.abs(this.car.speed) < 0.04 && Math.abs(throttle) < 0.05) this.car.speed = 0;

    const targetSteer = steer * 0.52;
    this.car.steerAngle += (targetSteer - this.car.steerAngle) * Math.min(1, 12 * this.delta);

    const turnDir = this.car.speed >= -0.2 ? 1 : -1;
    const speedFactor = Math.min(1, Math.abs(this.car.speed) / 4.5);
    this.car.heading -= this.car.steerAngle * 3.1 * speedFactor * turnDir * this.delta;

    const prevFloor = this.getFloorHeightAt(this.car.pos.x, this.car.pos.z);
    const fwdX = Math.cos(this.car.heading);
    const fwdZ = Math.sin(this.car.heading);
    this.car.pos.x += fwdX * this.car.speed * this.delta;
    this.car.pos.z += fwdZ * this.car.speed * this.delta;

    this.resolveCollisions();

    const nextFloor = this.getFloorHeightAt(this.car.pos.x, this.car.pos.z);
    if (this.car.onGround && nextFloor.groundY > 0.05) {
      this.car.pos.y = nextFloor.groundY;
      this.car.vy = Math.max(0, (nextFloor.groundY - prevFloor.groundY) / Math.max(this.delta, 0.008) * 0.95);
    } else {
      this.car.vy -= 24 * this.delta;
      this.car.pos.y += this.car.vy * this.delta;
      if (this.car.pos.y <= nextFloor.groundY) {
        this.car.pos.y = nextFloor.groundY;
        this.car.vy = 0;
        this.car.onGround = true;
      } else {
        this.car.onGround = false;
      }
    }
    this.car.onGround = this.car.pos.y <= nextFloor.groundY + 0.05;

    // Folio-style smashable props (benches, fences, crates, bricks)
    for (const sp of this.smashProps) {
      const m = sp.mesh;
      const dx = m.position.x - this.car.pos.x;
      const dz = m.position.z - this.car.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < sp.r + 1.25 && Math.abs(m.position.y - this.car.pos.y) < 1.6 && Math.abs(this.car.speed) > 1.2) {
        const nx = dist > 0.01 ? dx / dist : fwdX;
        const nz = dist > 0.01 ? dz / dist : fwdZ;
        const kick = Math.abs(this.car.speed) * 0.9 + 3.5;
        sp.vx = nx * kick + fwdX * 3.0;
        sp.vz = nz * kick + fwdZ * 3.0;
        sp.vy = 3.0 + Math.random() * 2.2;
        sp.rx = (Math.random() - 0.5) * 9;
        sp.ry = (Math.random() - 0.5) * 9;
        sp.rz = (Math.random() - 0.5) * 9;
        sp.restTimer = 0;
      }

      const moving = Math.hypot(sp.vx, sp.vz) > 0.04 || m.position.y > 0.02 || Math.abs(sp.vy) > 0.05;
      if (moving) {
        sp.vy -= 22 * this.delta;
        m.position.x += sp.vx * this.delta;
        m.position.y += sp.vy * this.delta;
        m.position.z += sp.vz * this.delta;
        m.rotation.x += sp.rx * this.delta;
        m.rotation.y += sp.ry * this.delta;
        m.rotation.z += sp.rz * this.delta;

        if (m.position.y <= 0) {
          m.position.y = 0;
          sp.vy = Math.abs(sp.vy) > 1.8 ? -sp.vy * 0.35 : 0;
          sp.vx *= Math.exp(-4.5 * this.delta);
          sp.vz *= Math.exp(-4.5 * this.delta);
          sp.rx *= 0.82;
          sp.ry *= 0.82;
          sp.rz *= 0.82;
        }
      } else if (m.position.distanceToSquared(sp.homePos) > 0.25) {
        sp.restTimer += this.delta;
        if (sp.restTimer > 14) {
          m.position.copy(sp.homePos);
          m.rotation.set(0, sp.homeRotY, 0);
          sp.vx = sp.vy = sp.vz = sp.rx = sp.ry = sp.rz = 0;
          sp.restTimer = 0;
        }
      }
    }

    this.car.group.position.copy(this.car.pos);
    this.car.group.rotation.y = -this.car.heading;

    const airPitch = !this.car.onGround ? THREE.MathUtils.clamp(-this.car.vy * 0.04, -0.35, 0.35) : 0;
    const targetRoll = -this.car.steerAngle * (this.car.speed / 14) * 0.11;
    const targetPitch = nextFloor.slopePitch + airPitch - (throttle * 0.035) + (this.car.braking && Math.abs(this.car.speed) > 1 ? 0.055 : 0);
    this.car.roll += (targetRoll - this.car.roll) * Math.min(1, 10 * this.delta);
    this.car.pitch += (targetPitch - this.car.pitch) * Math.min(1, 12 * this.delta);
    this.car.bodyPivot.rotation.x = this.car.roll;
    this.car.bodyPivot.rotation.z = this.car.pitch;

    const wheelDelta = (this.car.speed * this.delta) / 0.4;
    this.car.wheels.forEach((w) => {
      if (w.cylinder) {
        if (w.index === 0 || w.index === 2) w.cylinder.rotation.z += wheelDelta;
        else w.cylinder.rotation.z -= wheelDelta;
      }
      if (w.index === 0) w.container.rotation.y = Math.PI - this.car.steerAngle * 0.85;
      if (w.index === 1) w.container.rotation.y = -this.car.steerAngle * 0.85;
    });

    if (this.car.parts.stopLights) {
      this.car.parts.stopLights.visible = this.car.braking || (throttle < -0.1 && this.car.speed > 0.5);
    }
    if (this.car.parts.backLights) {
      this.car.parts.backLights.visible = this.car.speed < -0.3;
    }
    const blinkOn = Math.floor(this.elapsed * 3.5) % 2 === 0;
    if (this.car.parts.blinkerLeft) this.car.parts.blinkerLeft.visible = steer > 0.25 && blinkOn;
    if (this.car.parts.blinkerRight) this.car.parts.blinkerRight.visible = steer < -0.25 && blinkOn;

    if (this.car.boosting && Math.abs(this.car.speed) > 4) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#ff8a47', transparent: true, opacity: 0.88 })
      );
      m.position.set(
        this.car.pos.x - fwdX * 1.45 + (Math.random() - 0.5) * 0.5,
        this.car.pos.y + 0.42,
        this.car.pos.z - fwdZ * 1.45 + (Math.random() - 0.5) * 0.5
      );
      this.scene.add(m);
      this.boostTrails.push({ mesh: m, life: 0.4 });
    }
    for (let i = this.boostTrails.length - 1; i >= 0; i--) {
      const bt = this.boostTrails[i];
      bt.life -= this.delta;
      bt.mesh.scale.multiplyScalar(0.93);
      bt.mesh.material.opacity = Math.max(0, bt.life * 2);
      if (bt.life <= 0) {
        this.scene.remove(bt.mesh);
        this.boostTrails.splice(i, 1);
      }
    }

    if (this.cameraMode === 'isometric') {
      const dist = 24 * this.camZoom;
      const phi = Math.PI * 0.28;
      const offX = dist * Math.sin(phi) * Math.sin(this.camYawOrbit);
      const offY = dist * Math.cos(phi);
      const offZ = dist * Math.sin(phi) * Math.cos(this.camYawOrbit);

      const targetCamPos = new THREE.Vector3(
        this.car.pos.x + offX + fwdX * (this.car.speed * 0.14),
        offY + this.car.pos.y,
        this.car.pos.z + offZ + fwdZ * (this.car.speed * 0.14)
      );
      this.camera.position.lerp(targetCamPos, 1 - Math.exp(-6.5 * this.delta));
      this.camera.lookAt(this.car.pos.x, this.car.pos.y + 1.0, this.car.pos.z);
    } else {
      const chaseDist = 9.5 * this.camZoom;
      const targetCamPos = new THREE.Vector3(
        this.car.pos.x - fwdX * chaseDist,
        this.car.pos.y + 4.2 * this.camZoom,
        this.car.pos.z - fwdZ * chaseDist
      );
      this.camera.position.lerp(targetCamPos, 1 - Math.exp(-7.5 * this.delta));
      this.camera.lookAt(this.car.pos.x + fwdX * 4, this.car.pos.y + 1.4, this.car.pos.z + fwdZ * 4);
    }

    this.sunLight.position.set(this.car.pos.x + 24, 38, this.car.pos.z + 20);
    this.sunLight.target.position.copy(this.car.pos);

    let closest = null;
    let closestD = 3.6;
    for (const ex of this.exhibits) {
      const d = Math.hypot(this.car.pos.x - ex.padPos.x, this.car.pos.z - ex.padPos.z);
      if (ex.padMesh) ex.padMesh.material.opacity = d < 3.6 ? 0.96 : 0.45;
      if (ex.spinMesh) ex.spinMesh.rotation.y = this.elapsed * 0.7;
      if (d < closestD) {
        closestD = d;
        closest = ex;
      }
    }
    if (closest !== this.nearbyExhibit) {
      this.nearbyExhibit = closest;
      if (this.callbacks.onNearbyExhibit) this.callbacks.onNearbyExhibit(closest);
    }

    for (const c of this.collectibles) {
      if (c.collected) continue;
      c.mesh.rotation.y = this.elapsed * 1.4 + c.phase;
      c.mesh.position.y = c.y + Math.sin(this.elapsed * 2.5 + c.phase) * 0.16;
      if (Math.hypot(this.car.pos.x - c.x, this.car.pos.z - c.z) < 2.4 && Math.abs(this.car.pos.y - (c.y - 1.15)) < 2.2) {
        c.collected = true;
        c.mesh.visible = false;
        this.heartsCollected++;
        this.audio.playChime(783.99);
        if (this.callbacks.onHeartCollect) {
          this.callbacks.onHeartCollect(this.heartsCollected, this.collectibles.length);
        }
      }
    }

    if (this.flowerTriggerCooldown > 0) this.flowerTriggerCooldown -= this.delta;
    if (Math.hypot(this.car.pos.x, this.car.pos.z - 36) < 3.6 && this.flowerTriggerCooldown <= 0) {
      this.flowerTriggerCooldown = 2.6;
      this.spawnBlossomShower(0, 36);
    }

    for (let i = this.activeBlossoms.length - 1; i >= 0; i--) {
      const b = this.activeBlossoms[i];
      b.life -= this.delta;
      b.mesh.position.y += b.vy;
      b.mesh.position.x += b.vx;
      b.mesh.rotation.x += b.rot;
      if (b.mesh.position.y < 0.08 || b.life <= 0) {
        this.scene.remove(b.mesh);
        this.activeBlossoms.splice(i, 1);
      }
    }

    if (this.centerHeart) {
      this.centerHeart.rotation.y = this.elapsed * 0.5;
      this.centerHeart.position.y = 3.25 + Math.sin(this.elapsed * 1.5) * 0.14;
    }
    if (this.heartGlow) this.heartGlow.intensity = 6.2 + Math.sin(this.elapsed * 2.2) * 0.9;
    if (this.fireflies) this.fireflies.rotation.y = this.elapsed * 0.015;
    if (this.orbitRingA) {
      this.orbitRingA.rotation.x = this.elapsed * 0.35;
      this.orbitRingA.rotation.y = this.elapsed * 0.25;
    }
    if (this.orbitRingB) {
      this.orbitRingB.rotation.x = -this.elapsed * 0.3 + 0.7;
      this.orbitRingB.rotation.z = this.elapsed * 0.4;
    }

    const speedRatio = Math.min(1, Math.abs(this.car.speed) / 22);
    this.audio.updateEngine(speedRatio, this.car.boosting);
    if (this.callbacks.onSpeedUpdate) {
      this.callbacks.onSpeedUpdate(Math.round(Math.abs(this.car.speed) * 4.5));
    }

    // ── Multiplayer Remote Car Interpolation, Wayfinder & Telemetry ──
    this.pushNetworkState(false);

    if (this.remoteCar.connected) {
      if (this.remoteCar.pos.distanceTo(this.remoteCar.targetPos) > 18) {
        this.remoteCar.pos.copy(this.remoteCar.targetPos);
        this.remoteCar.heading = this.remoteCar.targetHeading;
      }
      const alpha = 1 - Math.exp(-12 * this.delta);
      this.remoteCar.pos.lerp(this.remoteCar.targetPos, alpha);
      let dAng = (this.remoteCar.targetHeading - this.remoteCar.heading) % (Math.PI * 2);
      if (dAng > Math.PI) dAng -= Math.PI * 2;
      if (dAng < -Math.PI) dAng += Math.PI * 2;
      this.remoteCar.heading += dAng * alpha;

      this.remoteCar.group.position.copy(this.remoteCar.pos);
      this.remoteCar.group.rotation.y = -this.remoteCar.heading;

      const rWheelDelta = (this.remoteCar.speed * this.delta) / 0.4;
      this.remoteCar.wheels.forEach((w) => {
        if (w.cylinder) {
          if (w.index === 0 || w.index === 2) w.cylinder.rotation.z += rWheelDelta;
          else w.cylinder.rotation.z -= rWheelDelta;
        }
        if (w.index === 0) w.container.rotation.y = Math.PI - this.remoteCar.steerAngle * 0.85;
        if (w.index === 1) w.container.rotation.y = -this.remoteCar.steerAngle * 0.85;
      });
      if (this.remoteCar.parts.stopLights) this.remoteCar.parts.stopLights.visible = this.remoteCar.braking;
      if (this.remoteCar.parts.backLights) this.remoteCar.parts.backLights.visible = this.remoteCar.speed < -0.3;

      if (this.remoteMarkerDiamond) {
        this.remoteMarkerDiamond.rotation.y = this.elapsed * 2.1;
        this.remoteMarkerDiamond.position.y = 3.1 + Math.sin(this.elapsed * 3.0) * 0.22;
      }
      if (this.remoteMarkerRing) {
        const s = 1 + Math.sin(this.elapsed * 3.5) * 0.08;
        this.remoteMarkerRing.scale.set(s, s, 1);
      }

      const dx = this.remoteCar.pos.x - this.car.pos.x;
      const dz = this.remoteCar.pos.z - this.car.pos.z;
      const dist = Math.hypot(dx, dz);

      if (this.localWayfinder) {
        if (dist > 5.5) {
          this.localWayfinder.visible = true;
          const ang = Math.atan2(dz, dx);
          this.localWayfinder.position.set(
            this.car.pos.x + Math.cos(ang) * 3.4,
            this.car.pos.y + 0.35 + Math.sin(this.elapsed * 4.0) * 0.06,
            this.car.pos.z + Math.sin(ang) * 3.4
          );
          this.localWayfinder.rotation.y = -ang;
        } else {
          this.localWayfinder.visible = false;
        }
      }

      if (dist <= 5.5 && !this.didPlayReunionChime) {
        this.didPlayReunionChime = true;
        this.audio.playChime(987.77);
      } else if (dist > 9) {
        this.didPlayReunionChime = false;
      }

      // Compute exact screen-space direction angle for HUD arrow
      const targetProj = this.remoteCar.pos.clone().add(new THREE.Vector3(0, 1.4, 0)).project(this.camera);
      const localProj = this.car.pos.clone().add(new THREE.Vector3(0, 1.0, 0)).project(this.camera);
      let sx = targetProj.x - localProj.x;
      let sy = targetProj.y - localProj.y;
      if (targetProj.z > 1) {
        sx = -sx;
        sy = -sy;
      }
      const screenAngleDeg = Math.atan2(-sy, sx) * (180 / Math.PI);

      if (this.callbacks.onPeerUpdate) {
        this.callbacks.onPeerUpdate({
          connected: true,
          distance: Math.round(dist),
          isNear: dist <= 5.5,
          screenAngleDeg
        });
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
