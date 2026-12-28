import { Wreckage } from './app/wreckage';
import { AmbientLife, WeatherBlend } from './app/ambient-life';
import { villageDetails } from './app/village-details';
import { infantryAtlas, infantryGeometry, type Part as InfantryPart } from './app/infantry';
import { UnitMotion } from './app/unit-motion';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildingAtlas, finishBuildingPart } from './app/building-surface';
import { DETAILED_IMPACTS, ScarGeometry, scorchGeometry, VehicleTrackGeometry } from './app/battle-wear';
import { battlefieldDetails, hippedRoofGeometry, riverDressing } from './app/environment-dressing';
import { foliageDepthMaterial, FoliageWind } from './app/foliage-wind';
import { MovementEffects } from './app/movement-effects';
import { AftermathSmoke } from './app/aftermath-smoke';
import { applyGroundLighting, BlastClouds, GroundLights, Precipitation, puddleMaterial, puffGeometry, SmokeCloud } from './app/atmosphere';
import * as THREE from 'three';
import { crewTuning } from '../simulation/specialists';
import { DEFAULT_PREFS, type Preferences } from '../persistence';
import { REGIONAL_STYLE } from './app/regional-style';
import { tacticalFoliageMaterial } from './app/tactical-foliage';
import { UnitBatches } from './app/unit-batches';
import { AdaptiveResolution } from './app/adaptive-resolution';
import { operationSector, operationTarget, OPERATION_RADIUS } from '../content/operations';
import { CONFIG } from '../content/config';
import { isNorthAfricanCountry } from '../content/campaigns';
import { COUNTRY_VARIATIONS } from '../content/country-variations';
import { battlefieldMetrics, MAX_SQUAD_CAP } from '../content/map-sizes';
import { getContent, unitDef } from '../content/validate';
import { equippedWeaponId, usesBackupRifle } from '../simulation/loadout';
import { isFoliageKind, isRiverAt, TERRAIN_KIND, type TerrainData } from '../simulation/terrain';
import { deriveRng, rngRange } from '../simulation/rng';
import type { AmbushOrder, Animal, Building, GroundImpact, PatrolArea, Season, SimEvent, SimState, Terrain, Unit, Vec2, WeatherKind } from '../simulation/types';
import { elevationAt } from '../simulation/elevation';
import { buildingArchitecture, FLOOR_HEIGHT, positionFacing, unitBuildingHeight } from '../simulation/buildings';
import { buildingDamage, buildingDamageStage, damagedBuildingColor } from './app/building-damage';
import { buildingRubbleGeometry } from './app/building-rubble';
import { BRIDGE, bridgeContains, bridgeDeckHeight, bridgeKey, bridgeRampLength } from '../simulation/bridges';
import type { BridgeSurface } from '../simulation/types';
import type { RendererPort, PreviewInfo, DragRect } from '../game/render-contract';
import { createBattleCamera } from './app/camera';
import { insideField, simulationToWorld, WORLD_UNITS_PER_PIXEL } from './app/coordinates';
import { tracerWorldEndpoints, weaponMuzzleWorldPosition } from './app/tracer';
import { vegetationBatches } from './app/vegetation';
import { damagedTreeGeometry, treeDamageStage } from './app/damaged-trees';
import { treeCellPosition } from '../simulation/tree-damage';
import { seasonGroundColor, seasonPalette } from './app/season-palette';
import { terrainSurfaceCanvas } from './app/terrain-surface';
import { BattleLighting, celestialAtTick, stormFlash, type CelestialState } from './app/lighting';
import { fenceSegments } from './app/fences';
import { fieldFortificationGeometry, type FieldFortification } from './app/field-fortifications';
import { groundImpactGeometry, GROUND_IMPACT_LOOK } from './app/ground-impacts';
import { drapedRingGeometry, heightfieldGeometry } from './app/heightfield';
import { HEADLIGHT_BEAM, headlightMaterial } from './app/headlights';
import { aimGunAtWorld } from './app/aiming';
import { latestNightContact } from '../simulation/perception';
import { strikeIsImminent } from '../simulation/incoming-fire';
import { dayNightAtTick } from '../simulation/daynight';
import { TANK_COMPONENTS } from '../simulation/tank-damage';

const COLORS = {
  ground: 0x566044, dirt: 0x746345, road: 0x827657, water: 0x355665, mud: 0x514638,
  friendly: 0x547ca1, enemy: 0x963f32, uniform: 0x68664d, metal: 0x353b35,
  sandbag: 0x9c8862, marker: 0xe4d59d, danger: 0xc64d36,
};
const TRACER_LIFETIME = .22;
type RenderShot = Extract<SimEvent, { type: 'shot' }> & { lastTargetHeight?: number };

/** Three.js view adapter. Simulation data is read-only; all motion here is cosmetic. */
export class BattleRenderer3D implements RendererPort {
  private prefs: Preferences = { ...DEFAULT_PREFS };
  private region = REGIONAL_STYLE.france;
  private country: keyof typeof REGIONAL_STYLE = 'france';
  private wetRoads: THREE.InstancedMesh | null = null;
  private readonly tacticalPoints = Array.from({ length: MAX_SQUAD_CAP }, () => new THREE.Vector3());
  private readonly tacticalCount = { value: 0 };
  private readonly foliageWind = new FoliageWind();
  private readonly puddleRain = new THREE.Vector2();
  private readonly movementEffects = new MovementEffects();
  private wreckage?: Wreckage;
  private readonly soilMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  private readonly aftermath = new AftermathSmoke();
  private readonly fadedMaterials = new Map<THREE.Material, THREE.Material>();
  private wearIds: number[] | null = null;
  private oldScars: THREE.Mesh<ScarGeometry> | null = null;
  private readonly unworn = new WeakMap<THREE.InstancedMesh, Float32Array>();
  readonly scene = new THREE.Scene();
  camera: THREE.OrthographicCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly resolution = new AdaptiveResolution();
  private pixelRatio = 1;
  private readonly field = new THREE.Group();
  private readonly terrainGroup = new THREE.Group();
  private readonly buildingsGroup = new THREE.Group();
  private readonly propsGroup = new THREE.Group();
  private readonly structureGroup = new THREE.Group();
  private readonly groundImpactGroup = new THREE.Group();
  private readonly damagedTreeGroup = new THREE.Group();
  private readonly treeInstances = new Map<number, Array<{ mesh: THREE.InstancedMesh; index: number }>>();
  private readonly damagedTreeViews = new Map<number, { stage: number; mesh: THREE.Mesh }>();
  private readonly groundImpactViews = new Map<number, THREE.Group>();
  private vehicleTracksView: THREE.Mesh<VehicleTrackGeometry, THREE.MeshBasicMaterial> | null = null;
  private vehicleTracksKey = '';
  private terrainZones: TerrainData['zones'] | null = null;
  private readonly unitGroup = new THREE.Group();
  private readonly animalGroup = new THREE.Group();
  private readonly animalViews: THREE.Group[] = [];
  private readonly motion = new WeakMap<THREE.Group, UnitMotion>();
  private readonly unitBatches = new UnitBatches();
  private readonly weatherGroup = new THREE.Group();
  private readonly stateFxGroup = new THREE.Group();
  private readonly retainedFxGroup = new THREE.Group();
  private readonly retainedFxViews = new Map<string, { signature: string; group: THREE.Group }>();
  private readonly retainedFxLive = new Set<string>();
  private readonly zoneGroup = new THREE.Group();
  private readonly overlayGroup = new THREE.Group();
  private readonly effectGroup = new THREE.Group();
  private readonly pendingTracers: RenderShot[] = [];
  private readonly firingAims = new Map<number, { direction: THREE.Vector3; bodyFacing: number; expiresAt: number; secondary: boolean }>();
  hoveredSoldier: number | null = null;
  private readonly markerLayer = document.createElement('div');
  private readonly deploymentMarker = document.createElement('i');
  private readonly friendlyMarkers = new Map<number, HTMLElement>();
  private readonly routeMarkers = new Map<string, HTMLElement>();
  private readonly markerPoint = new THREE.Vector3();
  private readonly unitViews = new Map<number, THREE.Group>();
  private readonly buildingViews = new Map<number, THREE.Group>();
  private readonly buildingFade = new WeakMap<THREE.Group, boolean>();
  private readonly unitHitTargets: THREE.Object3D[] = [];
  private readonly sharedGeometries: THREE.BufferGeometry[] = [];
  private readonly geometryCache = new Map<string, THREE.BufferGeometry>();
  private readonly sharedMaterials: THREE.Material[] = [];
  private readonly materialCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly basicMaterialCache = new Map<string, THREE.MeshBasicMaterial>();
  private readonly hitRaycaster = new THREE.Raycaster();
  private shakeTime = 0;
  private shakeMag = 0;
  cleanView = false;
  private readonly cameraOffset = new THREE.Vector3(0, 38, 10.8);
  private cameraPanX = 0;
  private cameraPanZ = 0;
  private effectTime = 0;
  private weatherBlend = new WeatherBlend();
  private ambientLife?: AmbientLife;
  private readonly scatter = new THREE.Vector3();
  private fieldMaterial: THREE.MeshStandardMaterial;
  private readonly fortificationMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  private season: Season = 'summer';
  private zoneKey = '';
  private overlayKey = '';
  private readonly particleTransform = new THREE.Object3D();
  private stateFxTick = -1;
  private precipitation: Precipitation | null = null;
  private blastClouds: BlastClouds | null = null;
  private readonly breeze = new THREE.Vector2();
  private readonly water = new THREE.Vector4();
  private readonly lighting: BattleLighting;
  private readonly weatherColor = new THREE.Color();
  private readonly cloudDrift = new THREE.Vector2();
  private readonly groundLights = new GroundLights();
  private readonly weatherFog = new THREE.FogExp2(0x242932);
  private terrain: Terrain | null = null;
  private groundMesh: THREE.Mesh | null = null;
  private headlightBeamMaterial: THREE.MeshBasicMaterial | null = null;
  private viewportHeight: number;
  private viewportWidth: number;
  private readonly fieldBounds = { width: CONFIG.field.width, height: CONFIG.field.height };

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.markerLayer.className = 'field-markers';
    this.markerLayer.setAttribute('aria-hidden', 'true');
    this.deploymentMarker.className = 'deployment-marker';
    this.deploymentMarker.hidden = true;
    this.markerLayer.append(this.deploymentMarker);
    canvas.after(this.markerLayer);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(0x20251b, 1);
    this.camera = createBattleCamera(width, height, this.fieldBounds);
    this.viewportHeight = height;
    this.viewportWidth = width;
    this.positionCamera();
    this.sizeFieldMarkers();
    this.scene.background = new THREE.Color(0x20251b);
    this.lighting = new BattleLighting(this.scene);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(this.field);
    this.field.add(this.movementEffects.mesh, this.aftermath.mesh);
    this.field.add(this.terrainGroup, this.groundImpactGroup, this.buildingsGroup, this.propsGroup, this.damagedTreeGroup, this.structureGroup, this.unitGroup, this.animalGroup, this.unitBatches.group, this.weatherGroup, this.stateFxGroup, this.retainedFxGroup, this.effectGroup, this.zoneGroup, this.overlayGroup);
    this.fieldMaterial = this.material(COLORS.ground, 0.98);
    this.sharedMaterials.push(this.fortificationMaterial, this.soilMaterial);

    this.buildGround();
  }

  private readonly infantryDetailSetters = new Set<(close: boolean) => void>();
  private infantryDetail = false;

  private infantryPart(part: InfantryPart, bent = false): THREE.BufferGeometry {
    return this.cachedGeometry('infantry:' + part + (bent ? '-bent' : ''), () => {
      const { geometry, setDetail } = infantryGeometry(part, bent);
      setDetail(this.infantryDetail);
      this.infantryDetailSetters.add(setDetail);
      return geometry;
    });
  }

  private uniformMaterial(color: number): THREE.MeshStandardMaterial {
    const key = 'uniform:' + color;
    let material = this.materialCache.get(key);
    if (!material) {
      // The neutral material owns the atlas for the lifetime of this cache.
      const map = color === 0xffffff ? infantryAtlas() : this.uniformMaterial(0xffffff).map;
      material = new THREE.MeshStandardMaterial({ color, map, roughness: .94 });
      this.materialCache.set(key, material);
      this.sharedMaterials.push(material);
    }
    return material;
  }

  private material(color: number, roughness = 0.9, transparent = false): THREE.MeshStandardMaterial {
    const key = `${color}:${roughness}:${transparent}`;
    const cached = this.materialCache.get(key);
    if (cached) return cached;
    const material = new THREE.MeshStandardMaterial({ color, roughness, transparent, depthWrite: !transparent });
    this.sharedMaterials.push(material);
    this.materialCache.set(key, material);
    return material;
  }

  setPreferences(prefs: Preferences): void {
    const recolor = prefs.friendlyColor !== this.prefs.friendlyColor || prefs.enemyColor !== this.prefs.enemyColor;
    this.prefs = prefs;
    this.renderer.shadowMap.enabled = prefs.shadows;
    this.applyResolution();
    if (recolor) { this.unitBatches.clear(); this.clearGroup(this.unitGroup, true, false); this.unitViews.clear(); this.unitHitTargets.length = 0; }
    for (const root of this.unitViews.values()) root.userData.selected = undefined;
    if (prefs.reducedMotion) this.shakeTime = this.shakeMag = 0;
  }

  private applyResolution(): void {
    const scale = this.prefs.renderScale * (this.prefs.graphics === 'auto' ? this.resolution.scale : 1);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2) * scale;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.lighting.setResolutionScale(scale);
  }

  resetCamera(): void {
    this.setOrbit(0, 16);
    this.setZoom(1);
  }

  /** Angles in degrees. Keep the original tactical view at the default detent. */
  setOrbit(heading: number, tilt: number): void {
    const yaw = THREE.MathUtils.degToRad(heading);
    const angle = tilt === 16 ? Math.atan2(10.8, 38) : THREE.MathUtils.degToRad(THREE.MathUtils.clamp(tilt, 5, 56));
    const radius = Math.hypot(38, 10.8), reach = radius * Math.sin(angle);
    this.cameraOffset.set(Math.sin(yaw) * reach, Math.cos(angle) * radius, Math.cos(yaw) * reach);
    this.positionCamera();
  }

  centerOn(pos: Vec2, amount: number): void {
    const [x, , z] = simulationToWorld(pos.x, pos.y, 0, this.fieldBounds);
    this.cameraPanX = THREE.MathUtils.lerp(this.cameraPanX, x, amount);
    this.cameraPanZ = THREE.MathUtils.lerp(this.cameraPanZ, z, amount);
    this.clampCameraPan();
    this.positionCamera();
  }

  private positionCamera(dx = 0, dz = 0): void {
    this.camera.position.copy(this.cameraOffset);
    this.camera.position.x += this.cameraPanX + dx;
    this.camera.position.z += this.cameraPanZ + dz;
    this.camera.lookAt(this.cameraPanX + dx, 0, this.cameraPanZ + dz);
    this.camera.updateMatrixWorld();
  }

  private geometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.sharedGeometries.push(geometry);
    return geometry;
  }

  private cachedGeometry<T extends THREE.BufferGeometry>(key: string, create: () => T): T {
    const cached = this.geometryCache.get(key);
    if (cached) return cached as T;
    const geometry = this.geometry(create());
    this.geometryCache.set(key, geometry);
    return geometry;
  }

  /** Automatic crawling switches models often; share their primitive shapes. */
  private modelGeometry<T extends THREE.BufferGeometry & { parameters: unknown }>(geometry: T): T {
    const key = `unit:${geometry.type}:${JSON.stringify(geometry.parameters)}`;
    const cached = this.geometryCache.get(key);
    if (cached) { geometry.dispose(); return cached as T; }
    this.geometryCache.set(key, geometry);
    return this.geometry(geometry);
  }

  private basicMaterial(color: number, opacity = 1): THREE.MeshBasicMaterial {
    const key = `${color}:${opacity}`;
    const cached = this.basicMaterialCache.get(key);
    if (cached) return cached;
    const material = new THREE.MeshBasicMaterial({ color, opacity, transparent: opacity < 1, side: THREE.DoubleSide, depthWrite: opacity >= 1 });
    this.sharedMaterials.push(material);
    this.basicMaterialCache.set(key, material);
    return material;
  }

  private headlightLamp(on: boolean): THREE.MeshStandardMaterial {
    const key = `headlight-lamp:${on}`;
    const cached = this.materialCache.get(key);
    if (cached) return cached;
    const material = new THREE.MeshStandardMaterial({ color: 0xffe1a1, emissive: on ? 0xffc962 : 0x000000, emissiveIntensity: on ? 1.6 : 0 });
    this.sharedMaterials.push(material);
    this.materialCache.set(key, material);
    return material;
  }

  private buildGround(data?: TerrainData): void {
    if (data) {
      const canvas = terrainSurfaceCanvas(data);
      if (canvas) {
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.fieldMaterial.map = texture;
        this.fieldMaterial.color.set(0xffffff);
        this.fieldMaterial.needsUpdate = true;
      }
    }
    const field = data?.terrain ? { width: data.terrain.cols * data.terrain.cell, height: data.terrain.rows * data.terrain.cell } : this.fieldBounds;
    const mesh = new THREE.Mesh(this.geometry(heightfieldGeometry(data?.terrain)), this.fieldMaterial);
    mesh.name = 'battlefield-ground';
    this.fieldMaterial.vertexColors = true;
    if (data?.terrain.elevation) applyGroundLighting(this.fieldMaterial, this.cloudDrift, this.groundLights, data.zones.river ? this.water : undefined);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.groundMesh = mesh;
    this.terrainGroup.add(mesh);
    const border = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[0, 0], [field.width, 0], [field.width, field.height], [0, field.height]].map(([x, y]) => new THREE.Vector3(...this.groundWorld(x!, y!, .008)))), new THREE.LineBasicMaterial({ color: 0xb4a57a }));
    this.terrainGroup.add(border);
  }

  private groundHeight(x: number, y: number): number {
    return this.terrain ? elevationAt(this.terrain, x, y) * WORLD_UNITS_PER_PIXEL : 0;
  }

  private groundWorld(x: number, y: number, offset = 0): [number, number, number] {
    return simulationToWorld(x, y, this.groundHeight(x, y) + offset, this.fieldBounds);
  }

  private placeOnGround(object: THREE.Object3D, x: number, offset: number, z: number): void {
    object.position.set(x, this.groundHeight(x / WORLD_UNITS_PER_PIXEL + this.fieldBounds.width / 2, z / WORLD_UNITS_PER_PIXEL + this.fieldBounds.height / 2) + offset, z);
  }

  get canvas(): HTMLCanvasElement { return this.renderer.domElement; }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    const zoom = this.camera.zoom;
    this.applyResolution();
    this.renderer.setSize(width, height, false);
    this.camera = createBattleCamera(width, height, this.fieldBounds);
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
    this.viewportHeight = height;
    this.viewportWidth = width;
    this.sizeFieldMarkers();
  }

  /** Leave room for the projected helmet and ground ring, independent of render scale. */
  private sizeFieldMarkers(): void {
    const pixels = this.viewportHeight * this.camera.zoom / (this.camera.top - this.camera.bottom);
    this.markerLayer.style.setProperty('--marker-gap', Math.max(8, Math.ceil(pixels * .39) + 2) + 'px');
    this.markerLayer.style.setProperty('--selection-size', Math.max(24, Math.ceil(pixels * .96) + 6) + 'px');
  }

  updateFrameTime(deltaMs: number): void {
    if (this.prefs.graphics !== 'auto' || this.resolution.sample(deltaMs) === null) return;
    this.applyResolution();
  }

  /** Set a bounded orthographic zoom; 1 is the default full-field view. */
  setZoom(zoom: number): number {
    const previousPanX = this.cameraPanX, previousPanZ = this.cameraPanZ;
    this.camera.zoom = THREE.MathUtils.clamp(zoom, 1, 3.5);
    this.sizeFieldMarkers();
    if (this.camera.zoom === 1) this.cameraPanX = this.cameraPanZ = 0;
    this.clampCameraPan();
    this.camera.position.x += this.cameraPanX - previousPanX;
    this.camera.position.z += this.cameraPanZ - previousPanZ;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    return this.camera.zoom;
  }

  getZoom(): number { return this.camera.zoom; }

  /** Pan the view by a screen-space drag, clamped so it stays over the field. */
  panByScreenPixels(deltaX: number, deltaY: number, viewportWidth: number, viewportHeight: number): void {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const moveRight = -deltaX * (this.camera.right - this.camera.left) / (this.camera.zoom * viewportWidth);
    const moveUp = deltaY * (this.camera.top - this.camera.bottom) / (this.camera.zoom * viewportHeight);
    const projected = Math.max(.25, up.x ** 2 + up.z ** 2);
    this.cameraPanX += right.x * moveRight + up.x * moveUp / projected;
    this.cameraPanZ += right.z * moveRight + up.z * moveUp / projected;
    this.clampCameraPan();
  }

  private clampCameraPan(): void {
    const zoom = Math.max(1, this.camera.zoom);
    // Leave a small pan allowance at full-field zoom, too; Ctrl-drag should
    // never silently turn into selection just because the camera is zoomed out.
    const allowance = Math.max(.25, 1 - 1 / zoom);
    const maxX = this.fieldBounds.width * WORLD_UNITS_PER_PIXEL * allowance / 2;
    const maxZ = this.fieldBounds.height * WORLD_UNITS_PER_PIXEL * allowance / 2;
    this.cameraPanX = THREE.MathUtils.clamp(this.cameraPanX, -maxX, maxX);
    this.cameraPanZ = THREE.MathUtils.clamp(this.cameraPanZ, -maxZ, maxZ);
  }

  /** Simulation pixels to viewport CSS pixels, including the camera's visible shake. */
  simulationToClient(pos: Vec2, height = 0): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !insideField(pos.x, pos.y, this.fieldBounds)) return null;
    const [x, y, z] = this.groundWorld(pos.x, pos.y, height);
    const point = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: rect.left + (point.x + 1) * rect.width / 2, y: rect.top + (1 - point.y) * rect.height / 2 };
  }

  clientToSimulation(clientX: number, clientY: number, clampToField = false): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2((clientX - rect.left) * 2 / rect.width - 1, 1 - (clientY - rect.top) * 2 / rect.height);
    this.hitRaycaster.setFromCamera(ndc, this.camera);
    this.groundMesh?.updateWorldMatrix(true, false);
    const surfaceHit = this.groundMesh ? this.hitRaycaster.intersectObject(this.groundMesh, false)[0]?.point : undefined;
    const hit = surfaceHit ?? this.hitRaycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (hit === null) return null;
    const sim = { x: hit.x / WORLD_UNITS_PER_PIXEL + this.fieldBounds.width / 2, y: hit.z / WORLD_UNITS_PER_PIXEL + this.fieldBounds.height / 2 };
    if (insideField(sim.x, sim.y, this.fieldBounds)) return sim;
    return clampToField ? { x: Math.max(0, Math.min(this.fieldBounds.width - .001, sim.x)), y: Math.max(0, Math.min(this.fieldBounds.height - .001, sim.y)) } : null;
  }

  /** Returns a renderer-only friendly-unit proxy hit; it never changes eligibility. */
  friendlyUnitAt(clientX: number, clientY: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2((clientX - rect.left) * 2 / rect.width - 1, 1 - (clientY - rect.top) * 2 / rect.height);
    this.hitRaycaster.setFromCamera(ndc, this.camera);
    const hits = this.hitRaycaster.intersectObjects(this.unitHitTargets, false);
    for (const hit of hits) {
      let parent: THREE.Object3D | null = hit.object;
      while (parent !== null && !parent.userData.unitId) parent = parent.parent;
      const id = parent?.userData.unitId as number | undefined;
      if (id !== undefined && parent?.userData.team === 'friendly') return id;
    }
    return null;
  }

  buildingAt(clientX: number, clientY: number): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    this.hitRaycaster.setFromCamera(new THREE.Vector2((clientX - rect.left) * 2 / rect.width - 1, 1 - (clientY - rect.top) * 2 / rect.height), this.camera);
    this.buildingsGroup.updateWorldMatrix(true, true);
    for (const hit of this.hitRaycaster.intersectObject(this.buildingsGroup, true)) {
      let object: THREE.Object3D | null = hit.object;
      while (object && !object.userData.buildingCenter) object = object.parent;
      if (object?.userData.buildingCenter) return object.userData.buildingCenter as Vec2;
    }
    return null;
  }

  rendererDiagnostics(): { geometries: number; textures: number; calls: number; triangles: number; pixelRatio: number } {
    return { geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, pixelRatio: this.pixelRatio };
  }

  rebuildStatic(state: SimState, data: TerrainData): void {
    this.movementEffects.reset();
    this.groundLights.reset();
    this.headlightBeamMaterial = null;
    this.foliageWind.advance(0, false);
    this.aftermath.reset();
    this.unitBatches.clear();
    this.overlayKey = '';
    this.region = REGIONAL_STYLE[data.campaignCountry ?? 'france'];
    this.country = data.campaignCountry ?? 'france';
    this.wetRoads = null;
    this.fadedMaterials.clear(); this.wearIds = null; this.oldScars = null;
    this.season = state.season ?? data.season ?? 'summer';
    const terrainWidth = state.terrain.cols * state.terrain.cell, terrainHeight = state.terrain.rows * state.terrain.cell;
    if (this.fieldBounds.width !== terrainWidth || this.fieldBounds.height !== terrainHeight) {
      this.fieldBounds.width = terrainWidth;
      this.fieldBounds.height = terrainHeight;
      this.camera = createBattleCamera(this.viewportWidth, this.viewportHeight, this.fieldBounds);
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      this.cameraPanX = 0; this.cameraPanZ = 0;
      this.positionCamera();
      this.sizeFieldMarkers();
      this.lighting.setFieldExtent(terrainWidth, terrainHeight);
    }
    this.firingAims.clear();
    this.pendingTracers.length = 0;
    this.terrain = state.terrain;
    this.terrain.bridges ??= data.zones.bridges;
    this.clearGroup(this.terrainGroup, true);
    this.clearGroup(this.buildingsGroup, true);
    this.clearGroup(this.propsGroup, true);
    this.clearGroup(this.structureGroup, true);
    this.clearGroup(this.groundImpactGroup, true); this.groundImpactViews.clear();
    this.vehicleTracksView = null; this.vehicleTracksKey = '';
    this.terrainZones = data.zones;
    this.clearGroup(this.damagedTreeGroup, true); this.damagedTreeViews.clear(); this.treeInstances.clear();
    this.clearGroup(this.unitGroup, true);
    this.clearGroup(this.effectGroup, true);
    this.clearGroup(this.weatherGroup, true);
    this.clearGroup(this.stateFxGroup, true);
    this.clearGroup(this.retainedFxGroup, true, false);
    this.retainedFxViews.clear();
    this.clearGroup(this.zoneGroup, true);
    this.clearGroup(this.overlayGroup, true);
    for (const geometry of this.sharedGeometries) geometry.dispose();
    for (const material of this.sharedMaterials) { (material as THREE.MeshStandardMaterial).map?.dispose(); material.dispose(); }
    this.sharedGeometries.length = 0;
    this.geometryCache.clear();
    this.infantryDetailSetters.clear();
    this.sharedMaterials.length = 0;
    this.materialCache.clear();
    this.basicMaterialCache.clear();
    this.unitViews.clear();
    this.hoveredSoldier = null;
    this.friendlyMarkers.clear();
    this.markerLayer.replaceChildren(this.deploymentMarker);
    this.buildingViews.clear();
    this.unitHitTargets.length = 0;

    // Recreate only the ground and terrain-owned geometry. Shared primitives/materials remain cached.
    this.fieldMaterial = this.material(seasonGroundColor(this.season, this.country), .98);
    this.sharedMaterials.push(this.fortificationMaterial, this.soilMaterial);
    this.wreckage = new Wreckage();
    this.groundImpactGroup.add(this.wreckage.mesh);
    this.buildGround(data);
    this.drawTerrain(data);
    this.scatterFenceDebris(state);
    this.propsGroup.add(villageDetails(data, (x, y) => this.groundWorld(x, y), this.breeze, this.scatter));
    this.propsGroup.add(riverDressing(data, (x, y) => this.groundWorld(x, y)));
    this.propsGroup.add(battlefieldDetails(data, (x, y) => this.groundWorld(x, y)));
    this.buildWetRoads(data);
    this.precipitation = new Precipitation(
      data.seed,
      this.fieldBounds.width * WORLD_UNITS_PER_PIXEL,
      this.fieldBounds.height * WORLD_UNITS_PER_PIXEL,
    );
    this.blastClouds = new BlastClouds(this.cachedGeometry('soft-puff', puffGeometry));
    this.weatherGroup.add(this.precipitation.rain, this.precipitation.snow, this.blastClouds.mesh);
    for (const building of state.buildings) this.building(building, state.seed);
    this.structures(state);
    this.updateGroundImpacts(state);
    this.updateVehicleTracks(state);
    if (state.wrecks?.length || this.wreckage?.mesh.visible) {
      this.wreckage?.sync(state.wrecks ?? [], state.ticks, (x, y) => this.groundWorld(x, y), this.weatherBlend.rainIntensity);
    }
    this.updateDamagedTrees(state);
    this.zoneKey = '';
    this.drawZones(state);
    this.weatherBlend = new WeatherBlend();
    this.scatter.set(0, 0, 0);
    this.ambientLife = new AmbientLife(data, this.buildingViews, (x, y) => this.groundWorld(x, y));
    this.weatherGroup.add(this.ambientLife.mesh);
    this.effectTime = 0;
    this.stateFxTick = -1;
  }

  private clearGroup(group: THREE.Group, dispose: boolean, pruneShared = true): void {
    for (const child of [...group.children]) {
      group.remove(child);
      if (!dispose) continue;
      child.traverse((object) => {
        if (object instanceof THREE.InstancedMesh) object.dispose();
        const mesh = object as THREE.Mesh;
        if (mesh.geometry && !this.sharedGeometries.includes(mesh.geometry)) mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        mats.forEach((mat) => { if (!this.sharedMaterials.includes(mat)) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); } });
      });
    }
    if (dispose && pruneShared) {
      const active = new Set<THREE.BufferGeometry>();
      const cached = new Set(this.geometryCache.values());
      this.field.traverse((object) => { const geometry = (object as THREE.Mesh).geometry; if (geometry) active.add(geometry); });
      for (let i = this.sharedGeometries.length - 1; i >= 0; i--) {
        const geometry = this.sharedGeometries[i]!;
        if (!active.has(geometry) && !cached.has(geometry)) { geometry.dispose(); this.sharedGeometries.splice(i, 1); }
      }
    }
  }

  private drawFenceKind(terrain: Terrain, kinds: Uint8Array, kind: number, positions: Array<{ x: number; y: number }>): void {
    if (!positions.length) return;
    const segments = positions.flatMap((p) => fenceSegments(terrain, kinds, p.x, p.y));
    const wood = kind === TERRAIN_KIND.woodFence;
    const cube = this.cachedGeometry('fence-cube', () => new THREE.BoxGeometry(1, 1, 1));
    const rails = new THREE.InstancedMesh(cube, this.material(wood ? 0x684d34 : 0x777367), segments.length * (wood ? 2 : 1));
    const transform = new THREE.Object3D();
    segments.forEach((segment, i) => {
      const from = new THREE.Vector3(...this.groundWorld(segment.from.x, segment.from.y));
      const to = new THREE.Vector3(...this.groundWorld(segment.to.x, segment.to.y));
      const direction = to.clone().sub(from);
      const center = from.clone().add(to).multiplyScalar(.5);
      transform.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), direction.clone().normalize());
      transform.scale.set(direction.length(), wood ? .045 : .22, wood ? .045 : .11);
      for (let level = 0; level < (wood ? 2 : 1); level++) {
        transform.position.copy(center); transform.position.y += wood ? .11 + level * .12 : .11;
        transform.updateMatrix(); rails.setMatrixAt(i * (wood ? 2 : 1) + level, transform.matrix);
      }
    });
    rails.instanceMatrix.needsUpdate = true;
    rails.castShadow = true; rails.receiveShadow = true;
    rails.userData.fenceKind = kind; rails.userData.fenceProp = true;
    this.propsGroup.add(rails);
    if (wood) {
      const endpoints = new Map(segments.flatMap((segment) => [segment.from, segment.to]).map((p) => [`${p.x}:${p.y}`, p]));
      const posts = new THREE.InstancedMesh(cube, this.material(0x59432e), endpoints.size);
      transform.rotation.set(0, 0, 0); transform.scale.set(.065, .32, .065);
      [...endpoints.values()].forEach((p, i) => {
        const [x, , z] = this.groundWorld(p.x, p.y);
        this.placeOnGround(transform, x, .16, z); transform.updateMatrix(); posts.setMatrixAt(i, transform.matrix);
      });
      posts.instanceMatrix.needsUpdate = true;
      posts.castShadow = true; posts.receiveShadow = true; posts.userData.fenceProp = true;
      this.propsGroup.add(posts);
    }
  }

  private scatterFenceDebris(state: SimState): void {
    const cells = state.demolishedFenceCells;
    if (!cells?.length) return;
    const { cols, cell } = state.terrain;
    const debris = new THREE.InstancedMesh(this.cachedGeometry('fence-cube', () => new THREE.BoxGeometry(1, 1, 1)),
      this.material(0x77664f), cells.length * 7);
    debris.name = 'fence-debris'; debris.userData.fenceProp = true;
    const piece = new THREE.Object3D();
    cells.forEach((id, index) => {
      const rng = deriveRng(state.seed, id);
      for (let n = 0; n < 7; n++) {
        // Scatter at the edges so the open passage stays legible.
        const angle = rngRange(rng, 0, Math.PI * 2), r = cell * rngRange(rng, .29, .52);
        const x = (id % cols + .5) * cell + Math.cos(angle) * r;
        const y = (Math.floor(id / cols) + .5) * cell + Math.sin(angle) * r;
        piece.position.set(...this.groundWorld(x, y, .025));
        piece.rotation.set(.12, -angle + .7, .08);
        piece.scale.set(n % 3 ? .09 : .19, .045, rngRange(rng, .04, .08));
        piece.updateMatrix(); debris.setMatrixAt(index * 7 + n, piece.matrix);
      }
    });
    this.propsGroup.add(debris);
  }

  private rebuildFences(state: SimState): void {
    for (const object of [...this.propsGroup.children]) {
      if (!object.userData.fenceProp) continue;
      this.propsGroup.remove(object);
      const mesh = object as THREE.InstancedMesh;
      mesh.dispose();
      // Geometry and materials belong to the renderer caches.
    }
    const terrain = state.terrain, kinds = terrain.kinds;
    if (!kinds) return;
    for (const kind of [TERRAIN_KIND.stoneFence, TERRAIN_KIND.woodFence]) {
      const positions: Array<{ x: number; y: number }> = [];
      for (let cell = 0; cell < kinds.length; cell++) {
        if (kinds[cell] === kind) positions.push({ x: cell % terrain.cols, y: Math.floor(cell / terrain.cols) });
      }
      this.drawFenceKind(terrain, kinds, kind, positions);
    }
    this.scatterFenceDebris(state);
    this.wearIds = null;
  }

  private drawTerrain(data: TerrainData): void {
    const { terrain, kinds } = data;
    const cell = terrain.cell;
    const rockGeo = this.geometry(new THREE.DodecahedronGeometry(0.2, 0));
    const flowerGeo = this.geometry(new THREE.SphereGeometry(0.035, 5, 4));
    const kindsToProps: number[] = [TERRAIN_KIND.trees, TERRAIN_KIND.oak, TERRAIN_KIND.beech, TERRAIN_KIND.birch, TERRAIN_KIND.pine, TERRAIN_KIND.fruitTree, TERRAIN_KIND.palm, TERRAIN_KIND.cypress, TERRAIN_KIND.olive, TERRAIN_KIND.acacia, TERRAIN_KIND.shrub, TERRAIN_KIND.tallGrass, TERRAIN_KIND.rocks, TERRAIN_KIND.obstacle, TERRAIN_KIND.stoneFence, TERRAIN_KIND.woodFence, TERRAIN_KIND.wildflower, TERRAIN_KIND.ruins];
    const groups = new Map<number, Array<{ x: number; y: number }>>();
    const windDepth = foliageDepthMaterial(this.foliageWind);
    const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
    const leaves = tacticalFoliageMaterial(0xffffff, this.tacticalPoints, this.tacticalCount, this.foliageWind);
    leaves.vertexColors = true;
    this.sharedMaterials.push(windDepth, bark, leaves);
    for (const kind of kindsToProps) groups.set(kind, []);
    for (let i = 0; i < kinds.length; i++) groups.get(kinds[i]!)?.push({ x: i % terrain.cols, y: Math.floor(i / terrain.cols) });
    for (const [kind, positions] of groups) {
      if (!positions.length) continue;
      if (isFoliageKind(kind)) {
        const helper = new THREE.Object3D();
        const tint = new THREE.Color();
        for (const part of vegetationBatches(kind, this.season)) {
          const mesh = new THREE.InstancedMesh(this.geometry(part.geometry), part.woody ? bark : leaves, positions.length);
          if (!part.woody) mesh.customDepthMaterial = windDepth;
          positions.forEach((p, i) => {
            const [x, , z] = this.groundWorld((p.x + .5) * cell, (p.y + .5) * cell);
            // Stable visual variation never consumes gameplay randomness.
            const variation = ((p.x * 73856093) ^ (p.y * 19349663) ^ data.seed) >>> 0;
            this.placeOnGround(helper, x, .025, z);
            helper.rotation.y = (variation % 360) * Math.PI / 180;
            helper.scale.setScalar(.86 + (variation % 23) * .01);
            helper.updateMatrix();
            mesh.setMatrixAt(i, helper.matrix);
            // Low plants reserve instance colors for blast wear. Keep snow neutral.
            if (!part.woody && kind !== TERRAIN_KIND.shrub && kind !== TERRAIN_KIND.tallGrass && this.season !== 'winter') {
              const warmth = ((variation >>> 8) & 255) / 255 - .5;
              mesh.setColorAt(i, tint.setRGB(1 + warmth * .46, 1 + warmth * .18, 1 - warmth * .22));
            }
            const cellIndex = p.y * terrain.cols + p.x, instances = this.treeInstances.get(cellIndex) ?? [];
            instances.push({ mesh, index: i }); this.treeInstances.set(cellIndex, instances);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData.vegetationKind = kind;
          this.propsGroup.add(mesh);
        }
      } else if (kind === TERRAIN_KIND.rocks || kind === TERRAIN_KIND.obstacle || kind === TERRAIN_KIND.ruins) {
        const mesh = new THREE.InstancedMesh(kind === TERRAIN_KIND.rocks ? rockGeo : new THREE.BoxGeometry(0.5, 0.45, 0.32), this.material(this.season === 'winter' ? 0xb7c0ba : kind === TERRAIN_KIND.rocks ? 0x625f53 : kind === TERRAIN_KIND.obstacle ? 0x555148 : 0x514a3c), positions.length);
        mesh.castShadow = true; mesh.receiveShadow = true;
        const helper = new THREE.Object3D();
        positions.forEach((p, i) => { const [x, , z] = this.groundWorld((p.x + 0.5) * cell, (p.y + 0.5) * cell); this.placeOnGround(helper, x, 0.13, z); helper.rotation.set(i * .12, i, i * .05); helper.updateMatrix(); mesh.setMatrixAt(i, helper.matrix); });
        this.propsGroup.add(mesh);
      } else if (kind === TERRAIN_KIND.stoneFence || kind === TERRAIN_KIND.woodFence) {
        this.drawFenceKind(terrain, kinds, kind, positions);
      } else if (kind === TERRAIN_KIND.wildflower) {
        if (this.season === 'winter') continue;
        const mesh = new THREE.InstancedMesh(flowerGeo, this.material(this.season === 'spring' ? 0xe3c3bb : this.season === 'autumn' ? 0xb48c49 : 0xc6a969), positions.length * 3);
        const helper = new THREE.Object3D();
        positions.forEach((p, i) => {
          const [x, , z] = this.groundWorld((p.x + .5) * cell, (p.y + .5) * cell);
          for (let dot = 0; dot < 3; dot++) {
            const j = i * 3 + dot;
            this.placeOnGround(helper, x + (dot - 1) * .1, .035, z + ((i + dot) % 2 ? .06 : -.06));
            helper.updateMatrix(); mesh.setMatrixAt(j, helper.matrix);
          }
        });
        this.propsGroup.add(mesh);
      }
    }

  }

  private buildWetRoads(data: TerrainData): void {
    const points: Vec2[] = [];
    for (const road of data.layout?.roads ?? data.zones.roads ?? []) {
      for (let index = 1; index < road.points.length; index++) {
        const from = road.points[index - 1]!, to = road.points[index]!;
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        for (let distance = 8; distance < length; distance += 22) {
          const t = distance / length, point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
          if (!isRiverAt(data.zones, data.seed, point.x, point.y)) points.push(point);
        }
      }
    }
    if (!points.length) return;
    const material = puddleMaterial(this.puddleRain);
    this.sharedMaterials.push(material);
    const mesh = new THREE.InstancedMesh(this.geometry(new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2)), material, points.length);
    const transform = new THREE.Object3D(), rng = deriveRng(data.seed, 0x574554);
    points.forEach((point, index) => {
      const [x, , z] = this.groundWorld(point.x, point.y);
      this.placeOnGround(transform, x, .018, z); transform.rotation.y = rngRange(rng, 0, Math.PI); transform.scale.set(rngRange(rng, .12, .3), 1, rngRange(rng, .04, .1)); transform.updateMatrix(); mesh.setMatrixAt(index, transform.matrix);
    });
    mesh.name = 'rain-road-puddles'; mesh.instanceMatrix.needsUpdate = true; mesh.visible = false;
    this.terrainGroup.add(mesh); this.wetRoads = mesh;
  }

  private building(building: Building, seed: number): void {
    const width = building.cols * CONFIG.terrain.cell * WORLD_UNITS_PER_PIXEL;
    const depth = building.rows * CONFIG.terrain.cell * WORLD_UNITS_PER_PIXEL;
    const center = { x: building.pos.x + building.cols * CONFIG.terrain.cell / 2, y: building.pos.y + building.rows * CONFIG.terrain.cell / 2 };
    const [x, , z] = this.groundWorld(center.x, center.y);
    const root = new THREE.Group(); this.placeOnGround(root, x, 0, z); this.buildingsGroup.add(root);
    root.userData.buildingId = building.id;
    const damageStage = buildingDamageStage(building);
    root.userData.damageStage = damageStage; this.buildingViews.set(building.id, root);
    const architecture = buildingArchitecture(building);
    const northAfrica = isNorthAfricanCountry(this.country);
    const styleId = COUNTRY_VARIATIONS[this.country].architecture;
    const floorHeight = FLOOR_HEIGHT * WORLD_UNITS_PER_PIXEL;
    const height = architecture.floors * floorHeight;
    const box = (w: number, h: number, d: number, px: number, py: number, pz: number, color: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(this.geometry(new THREE.BoxGeometry(w, h, d)), this.material(color));
      mesh.position.set(px, py, pz); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh); return mesh;
    };
    if (building.destroyed) {
      const groundY = this.groundHeight(center.x, center.y);
      const geometry = buildingRubbleGeometry(building, seed, width, depth,
        (dx, dz) => this.groundHeight(center.x + dx / WORLD_UNITS_PER_PIXEL, center.y + dz / WORLD_UNITS_PER_PIXEL) - groundY);
      const rubble = new THREE.Mesh(geometry, this.soilMaterial);
      rubble.name = 'building-rubble'; rubble.castShadow = true; rubble.receiveShadow = true; root.add(rubble); return;
    }
    root.userData.buildingCenter = center;
    const style = deriveRng(seed ^ Math.floor(building.pos.x * 13 + building.pos.y * 37), 0x484f5553);
    const variant = Math.floor(rngRange(style, 0, 4));
    const tint = (color: number, amount: number) => new THREE.Color(color).multiplyScalar(amount).getHex();
    const masonry = damagedBuildingColor(northAfrica ? this.region.wall
      : building.kind === 'hospital' ? 0xb5ac91 : building.kind === 'barn' ? 0x947b5e : this.region.wall, damageStage);
    const exposed = damageStage >= 3 && building.kind !== 'church' && building.kind !== 'castle';
    const shellHeight = exposed ? height - floorHeight * .56 : height;
    box(width * .94, shellHeight, depth * .94, 0, shellHeight / 2, 0, tint(masonry, rngRange(style, .9, 1.1))).userData.surface = 'plaster';
    for (let floor = 0; floor < architecture.floors; floor++) {
      const base = floor * floorHeight;
      if (floor > 0) box(width * .98, .055, depth * .98, 0, base, 0, 0x827b66);
      // Windows on every facade align with the simulation's firing slots.
      for (const fraction of [-.22, .22]) for (const side of [-1, 1]) {
        const glass = damageStage >= 2 ? 0x222722 : tint(this.region.shutter, .42);
        box(.31, .38, .035, width * fraction, base + .35, side * depth * .476, glass);
        box(.38, .05, .065, width * fraction, base + .14, side * depth * .48, 0xbeb49a);
        box(.035, .38, .31, side * width * .476, base + .35, depth * fraction, glass);
        box(.065, .05, .38, side * width * .48, base + .14, depth * fraction, 0xbeb49a);
      }
    }
    for (const side of [-1, 1]) {
      box(.23, .4, .035, 0, .2, side * depth * .48, 0x494232);
      box(.035, .4, .23, side * width * .48, .2, 0, 0x494232);
    }
    const seasonal = seasonPalette(this.season, this.country);
    const snowRoof = (color: number): number => new THREE.Color(color).lerp(new THREE.Color(seasonal.snow), seasonal.snowCover).getHex();
    const roofColor = snowRoof(damagedBuildingColor(northAfrica ? tint(this.region.roof, rngRange(style, .82, 1.16))
      : building.kind === 'church' ? 0x62666c : tint(this.region.roof, rngRange(style, .82, 1.16)), damageStage));
    let chimneyBase = height;
    if (exposed) {
      // A recessed, soot-darkened upper room and broken beams share the shell draw.
      const gap = height - shellHeight;
      box(width * .9, .025, depth * .9, 0, shellHeight, 0, 0x28231e);
      for (const side of [-1, 1]) {
        box(width * .94, gap, .075, 0, height - gap / 2, side * depth * .45, masonry);
        box(.075, gap, depth * .9, side * width * .45, height - gap / 2, 0, masonry);
      }
      const ruins = deriveRng(seed ^ building.id, 0x52414654);
      const side = building.id % 2 ? -1 : 1;
      box(.065, gap * .68, depth * .88, .12 * width * side, shellHeight + gap * .34, 0, 0x695745);
      for (let i = 0; i < 8; i++) {
        const x = (i - 3.5) * width / 8 * side;
        const intact = i < (damageStage === 3 ? 3 : 1);
        const length = intact ? depth : depth * rngRange(ruins, .12, .58);
        const tilt = intact ? 0 : rngRange(ruins, -.43, -.1);
        const beam = box(.055, .075, length, x, height + length * Math.sin(tilt) / 2, (depth - length) * .49, 0x55402d);
        beam.rotation.x = tilt;
        const cover = intact ? depth : length * rngRange(ruins, .2, .65);
        const panel = box(width / 8, .08, cover, x, height + .07 + cover * Math.sin(tilt) / 2, (depth - cover) * .49, roofColor);
        panel.rotation.x = tilt;
        panel.userData.surface = 'tile';
        if (!intact) {
          const fragment = box(.14, .065, depth * rngRange(ruins, .12, .32), x,
            shellHeight + .075, depth * rngRange(ruins, -.33, .14), i % 2 ? 0x584331 : 0x796a58);
          fragment.rotation.set(.1, rngRange(ruins, -1, 1), .18);
        }
      }
    } else if (architecture.roofStyle === 'pitched') {
      const rise = Math.min(styleId === 'german' ? 1 : .85, Math.min(width, depth) * (styleId === 'italian' ? .22 : .3 + variant * .035));
      chimneyBase += rise * .64;
      if (variant === 2 && building.kind !== 'church' && building.kind !== 'barn') {
        const roof = new THREE.Mesh(this.geometry(hippedRoofGeometry(width * 1.04, depth * 1.04, rise)), this.material(roofColor));
        roof.userData.surface = 'tile'; roof.position.y = height; roof.castShadow = true; root.add(roof);
      } else {
        const span = Math.min(width, depth) * 1.04, length = Math.max(width, depth) * 1.04;
        const profile = new THREE.Shape();
        profile.moveTo(-span / 2, 0); profile.lineTo(0, rise); profile.lineTo(span / 2, 0); profile.closePath();
        const roof = new THREE.Mesh(this.geometry(new THREE.ExtrudeGeometry(profile, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2)), this.material(roofColor));
        roof.rotation.y = width > depth ? Math.PI / 2 : 0;
        roof.userData.surface = 'tile'; roof.position.y = height; roof.castShadow = true; root.add(roof);
        // Ridge caps and a narrow dormer change silhouettes at tactical zoom.
        box(width > depth ? length : .06, .05, width > depth ? .06 : length, 0, height + rise, 0, tint(roofColor, .85));
        if (variant === 1 && building.kind === 'house') box(.3, .22, .25, 0, height + rise * .46, depth * .22, masonry);
      }
    } else {
      box(width, .1, depth, 0, height, 0, snowRoof(damagedBuildingColor(northAfrica ? tint(this.region.wall, .76) : 0x8d8878, damageStage))).userData.surface = 'deck';
      for (const side of [-1, 1]) {
        box(width, .17, .07, 0, height + .13, side * depth * .47, masonry);
        box(.07, .17, depth, side * width * .47, height + .13, 0, masonry);
      }
      if (architecture.rooftopAccess) {
        box(.35, .38, .4, 0, height + .24, 0, masonry);
        box(.2, .27, .025, 0, height + .18, .21, 0x494232);
        box(.42, .06, .47, 0, height + .46, 0, 0x696653);
      }
    }
    // Shallow plaster wear and foundation courses stay within the collision shell.
    box(width * .95, .1, depth * .95, 0, .05, 0, tint(masonry, .72));
    for (const side of [-1, 1]) {
      box(width * .18, .12, .012, width * (variant % 2 ? .3 : -.3), .13, side * depth * .478, tint(masonry, .8));
      box(.34, .055, .18, 0, .04, side * depth * .49, 0x8c826a);
    }
    // Small regional construction details reinforce the generated local names.
    if (northAfrica) {
      // Shared North African street front: shaded windows, awnings, parapet and
      // flat roof. Each country below adds its own architectural signature.
      for (const side of [-1, 1]) for (const fraction of [-.22, .22]) {
        box(.075, .4, .045, width * fraction - .2, .35, side * depth * .49, this.region.shutter);
        box(.075, .4, .045, width * fraction + .2, .35, side * depth * .49, this.region.shutter);
        box(width * .3, .035, .17, width * fraction, .68, side * depth * .56, tint(this.region.shutter, .9));
      }
      box(width * .94, .035, .055, 0, height + .025, depth * .46, tint(masonry, .8));
      if (building.kind === 'house' && variant % 2 === 0) {
        // Rooftop shade pergola: four short posts and a reed mat.
        for (const side of [-1, 1]) for (const zSide of [-1, 1])
          box(.04, .34, .04, side * width * .28, height + .17, zSide * depth * .28, 0x6f5b40);
        box(width * .58, .035, depth * .58, 0, height + .35, 0, 0x8c7b58);
      }
      if (styleId === 'moroccan') {
        // Painted zellige band and warm ochre base trim.
        for (const side of [-1, 1]) {
          for (let band = 0; band < 4; band++) {
            box(width * .21, .06, .045, -width * .33 + band * width * .22, height * .7, side * depth * .487,
              band % 2 ? this.region.trim : 0xc78b52);
          }
          box(width * .94, .045, .04, 0, .94, side * depth * .487, tint(this.region.trim, .88));
        }
      } else if (styleId === 'algerian') {
        // French-colonial white cornice and blue-painted floor band.
        for (const side of [-1, 1]) {
          box(width * .98, .07, .06, 0, height - .04, side * depth * .48, tint(this.region.trim, .95));
          box(width * .98, .035, .05, 0, floorHeight * .92, side * depth * .48, this.region.trim);
        }
      } else if (styleId === 'tunisian') {
        // Sidi Bou Saïd blue doors and whitewashed roof edge.
        for (const side of [-1, 1]) {
          box(width * .18, .48, .045, 0, .25, side * depth * .49, this.region.trim);
          box(width * .9, .055, .05, 0, height + .07, side * depth * .46, this.region.trim);
        }
      } else if (styleId === 'libyan') {
        // Italianate ground-floor arcade on some street elevations.
        if (variant % 2 === 0 && building.kind !== 'castle') {
          const front = depth * .56;
          for (const fraction of [-.34, 0, .34]) box(.07, .74, .07, width * fraction, .37, front, tint(masonry, .94));
          box(width * .9, .09, .12, 0, .78, front, tint(masonry, .9));
        }
      } else if (styleId === 'egyptian') {
        // Painted geometric cornice and a storeroom roof vent.
        for (const side of [-1, 1]) {
          box(width * .94, .08, .04, 0, height * .72, side * depth * .487, this.region.trim);
          box(width * .94, .045, .04, 0, height * .78, side * depth * .487, 0xb98442);
        }
        if (building.kind === 'barn') {
          box(.3, .55, .3, width * .22, height + .275, depth * .18, masonry);
          box(.38, .045, .38, width * .22, height + .56, depth * .18, tint(this.region.trim, .9));
        }
      }
    } else if (styleId === 'german') {
      for (const side of [-1, 1]) {
        box(width * .95, .055, .035, 0, floorHeight * .9, side * depth * .48, this.region.trim);
        for (const fraction of [-.4, 0, .4]) box(.045, height, .035, width * fraction, height / 2, side * depth * .48, this.region.trim);
      }
    } else if (!exposed && styleId === 'dutch' && architecture.roofStyle === 'pitched') {
      for (let step = 0; step < 3; step++) box(width * (.65 - step * .17), .13, .09, 0, height + .1 + step * .13, depth * .49, masonry);
      box(width * .92, .045, .06, 0, height + .05, depth * .49, this.region.trim);
    } else if (!exposed && styleId === 'italian' && architecture.roofStyle === 'pitched') {
      box(width > depth ? width : .06, .055, width > depth ? .06 : depth, 0, height + Math.min(.75, Math.min(width, depth) * 1.04 * .35), 0, snowRoof(0xc08152));
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        box(.1, height * .86, .1, sx * width * .465, height * .43, sz * depth * .465, tint(masonry, 1.05));
    } else if (styleId === 'flemish') {
      for (const side of [-1, 1]) for (const level of [.3, .65]) box(width * .95, .035, .025, 0, height * level, side * depth * .48, this.region.trim);
      for (let step = 0; step < 3; step++) for (const side of [-1, 1])
        box(width * (.34 - step * .11), .11, .07, 0, height + .04 + step * .11, side * depth * .49, this.region.trim);
    } else if (styleId === 'norman') {
      for (const side of [-1, 1]) for (const fraction of [-.22, .22]) {
        box(.075, .4, .045, width * fraction - .2, .35, side * depth * .49, this.region.shutter);
        box(.075, .4, .045, width * fraction + .2, .35, side * depth * .49, this.region.shutter);
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        box(.1, height, .1, sx * width * .465, height / 2, sz * depth * .465, this.region.trim);
    } else if (styleId === 'luxembourg') {
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        box(.11, height, .11, sx * width * .465, height / 2, sz * depth * .465, this.region.trim);
      if (!exposed && architecture.roofStyle === 'pitched') {
        box(.28, .18, .32, width * .16, height + .28, depth * .2, this.region.trim);
      }
      for (const side of [-1, 1]) for (const fraction of [-.22, .22]) {
        box(.075, .4, .045, width * fraction - .2, .35, side * depth * .49, this.region.shutter);
        box(.075, .4, .045, width * fraction + .2, .35, side * depth * .49, this.region.shutter);
      }
    } else {
      for (const side of [-1, 1]) for (const fraction of [-.22, .22]) {
        box(.075, .4, .045, width * fraction - .2, .35, side * depth * .49, this.region.shutter);
        box(.075, .4, .045, width * fraction + .2, .35, side * depth * .49, this.region.shutter);
      }
    }
    if (!exposed && !northAfrica && building.kind !== 'church' && building.kind !== 'castle') {
      const top = chimneyBase + .38, x = width * .22, z = depth * .18;
      box(.18, top - height, .2, x, (height + top) / 2, z, damagedBuildingColor(0x895a44, damageStage));
      box(.24, .055, .26, x, top, z, snowRoof(0xa69379));
      box(.13, .012, .15, x, top + .03, z, 0x332c27);
      if (damageStage === 0) {
        if (building.kind === 'house' || building.kind === 'hospital') root.userData.chimney = new THREE.Vector3(x, top + .13, z);
        // Regionally colored chimney pots and sill courses share the building batch.
        const clay = this.country === 'italy' || this.country === 'france' ? 0xb16441 : this.region.roof;
        for (const side of [-1, 1]) {
          box(.067, .105, .075, x + side * .05, top + .08, z, clay);
          box(.083, .025, .09, x + side * .05, top + .14, z, snowRoof(clay));
          box(width * .72, .042, .058, 0, floorHeight * .27, side * depth * .49, this.region.shutter);
        }
      }
    }
    if (building.kind === 'windmill' && !exposed) {
      const towerH = height * 1.25;
      const tower = new THREE.Mesh(this.geometry(new THREE.CylinderGeometry(.3, .42, towerH, 8)), this.material(tint(masonry, .94)));
      tower.position.set(0, towerH / 2, 0); tower.castShadow = true; root.add(tower);
      const cap = new THREE.Mesh(this.geometry(new THREE.ConeGeometry(.44, .32, 8)), this.material(snowRoof(0x6b5c4a)));
      cap.position.set(0, towerH + .16, 0); cap.castShadow = true; root.add(cap);
      for (const angle of [0, Math.PI / 2]) {
        const blade = box(.08, 1.15, .05, 0, towerH + .08, depth * .56, 0x5d5040);
        blade.rotation.z = angle;
      }
      box(.18, .18, .12, 0, towerH + .08, depth * .58, 0x473d31);
    }
    if (building.kind === 'caravanserai' && !exposed) {
      // A fortified trading inn: central gate, arcaded frontage and corner turrets.
      box(width * .2, .64, .06, 0, .32, depth * .49, 0x2c2821);
      box(width * .27, .1, .07, 0, .68, depth * .5, this.region.trim);
      for (const fraction of [-.38, -.25, .25, .38]) box(.07, .6, .07, width * fraction, .3, depth * .52, tint(masonry, .9));
      box(width * .82, .08, .12, 0, .64, depth * .52, tint(masonry, .88));
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        box(.3, .55, .3, sx * width * .44, height + .27, sz * depth * .4, tint(masonry, .94));
      if (northAfrica) for (const side of [-1, 1]) box(width * .9, .05, .05, 0, height + .05, side * depth * .46, this.region.trim);
    }
    if (building.kind === 'pigeonTower' && !exposed) {
      const towerH = height * .8;
      box(width * .58, towerH, depth * .58, 0, height + towerH / 2, 0, tint(masonry, .97));
      for (let row = 0; row < 3; row++) for (const fraction of [-.2, .2])
        box(.075, .075, .025, width * .58 * fraction, height + towerH * (.2 + row * .22), depth * .58 * .5 + .014, 0x2f2b25);
      const cap = new THREE.Mesh(this.geometry(new THREE.ConeGeometry(.38, .3, 4)), this.material(tint(this.region.roof, .9)));
      cap.position.set(0, height + towerH + .15, 0); cap.rotation.y = Math.PI / 4; cap.castShadow = true; root.add(cap);
    }
    if (architecture.balcony) {
      const balconyZ = depth / 2 + .22, balconyWidth = width * .76;
      box(balconyWidth, .08, .6, 0, floorHeight, balconyZ, 0x8e8872);
      box(balconyWidth, .045, .045, 0, floorHeight + .25, balconyZ + .26, 0x4d544c);
      for (let i = 0; i < 7; i++) box(.025, .25, .025, balconyWidth * (i / 6 - .5), floorHeight + .13, balconyZ + .26, 0x4d544c);
      for (const side of [-1, 1]) box(.035, .25, .55, side * balconyWidth / 2, floorHeight + .13, balconyZ, 0x4d544c);
    }
    if (building.kind === 'church' || building.kind === 'castle') {
      if (northAfrica) {
        if (building.kind === 'church') {
          // Mosque: a low dome and a corner minaret replace the European steeple.
          const span = Math.min(width, depth);
          const dome = new THREE.Mesh(this.geometry(new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
            this.material(tint(this.region.wall, 1.05)));
          dome.scale.set(span * .28, span * .22, span * .28);
          dome.position.set(0, height + .02, 0); dome.castShadow = true; root.add(dome);
          box(span * .56, .06, span * .56, 0, height + .02, 0, tint(masonry, .9));
          const minaretX = width * .3, minaretZ = depth * .3;
          const minaretHeight = styleId === 'egyptian' ? 1.55 : styleId === 'moroccan' ? 1.16 : styleId === 'tunisian' ? 1.32 : 1.24;
          box(.23, minaretHeight, .23, minaretX, height + minaretHeight / 2, minaretZ, tint(this.region.wall, .98));
          if (styleId === 'moroccan' || styleId === 'tunisian') {
            box(.28, .055, .28, minaretX, height + minaretHeight * .78, minaretZ, this.region.trim);
          }
          box(.31, .08, .31, minaretX, height + minaretHeight + .03, minaretZ, tint(masonry, .88));
          const cap = new THREE.Mesh(this.geometry(new THREE.ConeGeometry(styleId === 'egyptian' ? .16 : .2, styleId === 'egyptian' ? .42 : .32, 4)),
            this.material(tint(this.region.roof, .9)));
          cap.position.set(minaretX, height + minaretHeight + .22, minaretZ); cap.rotation.y = Math.PI / 4; cap.castShadow = true; root.add(cap);
        } else {
          // Kasbah: corner towers and a crenellated parapet.
          const towerHeight = styleId === 'moroccan' ? .52 : styleId === 'libyan' ? .36 : .42;
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const tx = sx * width * .42, tz = sz * depth * .4;
            box(.36, towerHeight, .36, tx, height + towerHeight * .45, tz, tint(masonry, .94));
            for (const dx of [-.11, 0, .11]) box(.075, .12, .36, tx + dx, height + towerHeight * .78, tz, tint(masonry, .88));
          }
          if (styleId === 'algerian' || styleId === 'tunisian') {
            for (const side of [-1, 1]) box(width * .86, .045, .05, 0, height + .2, side * depth * .45, this.region.trim);
          }
          for (const side of [-1, 1]) {
            box(width * .9, .12, .08, 0, height + .11, side * depth * .45, tint(masonry, .9));
            box(.08, .12, depth * .86, side * width * .45, height + .11, 0, tint(masonry, .9));
          }
        }
      } else {
        const tower = new THREE.Mesh(this.geometry(new THREE.CylinderGeometry(.22, .3, .65, 6)), this.material(0x777467));
        tower.position.set(width * .28, height + .4, depth * .28); tower.castShadow = true; root.add(tower);
        if (building.kind === 'church') {
          const spire = new THREE.Mesh(this.geometry(new THREE.ConeGeometry(.34, .8, 4)), this.material(snowRoof(0x555e5c)));
          spire.position.set(width * .28, height + 1.08, depth * .28); spire.rotation.y = Math.PI / 4; spire.castShadow = true; root.add(spire);
        }
      }
    }
    if (damageStage > 0) root.add(buildingDamage(building, width, depth, height, architecture.roofStyle === 'pitched', (color) => this.material(color), exposed));
    this.batchBuilding(root);
  }

  /** One draw per static shell. Damage groups and tactical fading stay independent. */
  private batchBuilding(root: THREE.Group): void {
    const parts: THREE.BufferGeometry[] = [];
    for (const child of [...root.children]) {
      if (!(child instanceof THREE.Mesh) || !(child.material instanceof THREE.MeshStandardMaterial)) continue;
      child.updateMatrix();
      const source = child.geometry as THREE.BufferGeometry;
      const part = source.index ? source.toNonIndexed() : source.clone();
      part.applyMatrix4(child.matrix);
      finishBuildingPart(part, child.material.color, child.userData.surface, root.userData.damageStage);
      parts.push(part);
      root.remove(child);
      const index = this.sharedGeometries.indexOf(source);
      if (index >= 0) this.sharedGeometries.splice(index, 1);
      source.dispose();
    }
    let material = this.materialCache.get('building-shell');
    if (!material) {
      material = new THREE.MeshStandardMaterial({ vertexColors: true, map: buildingAtlas(), roughness: .94 });
      this.materialCache.set('building-shell', material);
      this.sharedMaterials.push(material);
    }
    const merged = this.geometry(mergeGeometries(parts)!); parts.forEach((part) => part.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = 'building-shell'; mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
  }

  private deck(bridge: BridgeSurface): void {
    const scale = WORLD_UNITS_PER_PIXEL, key = bridgeKey(bridge);
    const group = new THREE.Group(); group.userData.bridgeKey = key; group.userData.bridgeType = bridge.type;
    const [x, , z] = this.groundWorld(bridge.x, bridge.y); this.placeOnGround(group, x, 0, z);
    if (bridge.axis === 'vertical') group.rotation.y = -Math.PI / 2;
    const half = bridge.halfLength, flat = half - bridgeRampLength(bridge);
    const height = bridge.type === 'pontoon' ? BRIDGE.lowHeight : BRIDGE.raisedHeight;
    const points = bridge.type === 'pontoon' ? [[-half, height], [half, height]] : [[-half, 0], [-flat, height], [flat, height], [half, 0]];
    const profile = new THREE.Shape();
    points.forEach(([along, top], i) => i ? profile.lineTo(along! * scale, top! * scale) : profile.moveTo(along! * scale, top! * scale));
    for (const [along, top] of [...points].reverse()) profile.lineTo(along! * scale, (top! - BRIDGE.thickness) * scale);
    profile.closePath();
    const color = bridge.type === 'stone' ? 0x777366 : bridge.type === 'pontoon' ? 0x827558 : 0x73654f;
    const matKey = `bridge:${key}:${color}`;
    let mat = this.materialCache.get(matKey);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ color, roughness: .95, transparent: true }); this.materialCache.set(matKey, mat); this.sharedMaterials.push(mat); }
    const geometry = this.cachedGeometry(`bridge-profile:${half}:${bridge.halfWidth}:${height}`, () => new THREE.ExtrudeGeometry(profile, { depth: bridge.halfWidth * 2 * scale, bevelEnabled: false, steps: 1 }));
    const deck = new THREE.Mesh(geometry, mat); deck.position.z = -bridge.halfWidth * scale;
    deck.userData.bridgeDeck = true; deck.castShadow = true; deck.receiveShadow = true; group.add(deck);
    if (bridge.type === 'pontoon') {
      const count = Math.max(2, Math.ceil(half * 2 / 24));
      const floats = new THREE.InstancedMesh(this.cachedGeometry(`pontoon-float:${bridge.halfWidth}`,
        () => new THREE.CapsuleGeometry(.1, (bridge.halfWidth * 2 + 12) * scale - .2, 2, 6)), this.material(0x485348), count);
      floats.name = 'pontoon-floats';
      const transform = new THREE.Object3D(); transform.rotation.x = Math.PI / 2;
      for (let i = 0; i < count; i++) {
        transform.position.set((-half + (i + .5) * half * 2 / count) * scale, .025, 0);
        transform.updateMatrix(); floats.setMatrixAt(i, transform.matrix);
      }
      floats.instanceMatrix.needsUpdate = true; floats.castShadow = true; group.add(floats);
      const seams: THREE.Vector3[] = [];
      for (let along = -half + 5; along < half; along += 5) {
        for (const side of [-1, 1]) seams.push(new THREE.Vector3(along * scale, height * scale + .008, side * bridge.halfWidth * scale));
      }
      group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seams),
        new THREE.LineBasicMaterial({ color: 0x504935, transparent: true, opacity: .65 })));
    }
    if (bridge.type !== 'pontoon') for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(this.cachedGeometry(`bridge-rail:${flat}`, () => new THREE.BoxGeometry(flat * 2 * scale, .08, .06)), this.material(0x59584c));
      rail.position.set(0, height * scale + .18, side * bridge.halfWidth * scale); group.add(rail);
      for (const end of [-1, 1]) {
        const pier = new THREE.Mesh(this.cachedGeometry('bridge-pier', () => new THREE.BoxGeometry(.22, BRIDGE.raisedHeight * scale, .2)), this.material(0x69675a));
        pier.position.set(end * flat * scale, height * scale / 2, side * (bridge.halfWidth + 3) * scale); group.add(pier);
      }
    }
    this.structureGroup.add(group);
  }

  private structures(state: SimState): void {
    const build = (kind: FieldFortification, id: number, pos: Vec2) => {
      const [x, y, z] = this.groundWorld(pos.x, pos.y);
      const geometry = fieldFortificationGeometry(kind, (state.seed ^ Math.imul(id, 159)) >>> 0,
        (dx, dz) => this.groundHeight(pos.x + dx / WORLD_UNITS_PER_PIXEL, pos.y + dz / WORLD_UNITS_PER_PIXEL) - y);
      const mesh = new THREE.Mesh(geometry, this.fortificationMaterial);
      mesh.name = `field-${kind}`; mesh.userData.fortificationId = id; mesh.position.set(x, y, z);
      mesh.castShadow = true; mesh.receiveShadow = true; this.structureGroup.add(mesh);
    };
    for (const b of state.sandbags) build('sandbag', b.id, b.pos);
    for (const shelter of state.shelters) build('shelter', shelter.id, shelter.pos);
    for (const t of state.trenches) build('trench', t.id, t.pos);
    for (const b of state.bunkers) build('bunker', b.id, b.pos);
    for (const pit of state.mortarPits) build('mortarPit', pit.id, pit.pos);
    for (const wire of state.barbedWire) build('barbedWire', wire.id, wire.pos);
    for (const bridge of state.terrain.bridges ?? []) this.deck(bridge);
    for (const mine of state.mines) { const [x, , z] = this.groundWorld(mine.pos.x, mine.pos.y); const m = new THREE.Mesh(this.geometry(new THREE.CylinderGeometry(.09, .1, .035, 8)), this.material(mine.kind === 'at' ? 0x726f5a : 0x77704d)); this.placeOnGround(m, x, .025, z); this.structureGroup.add(m); }
    for (const site of state.constructionSites) {
      const [x, , z] = this.groundWorld(site.pos.x, site.pos.y);
      const width = CONFIG.barbedWire.halfLength * 2, depth = CONFIG.barbedWire.halfDepth * 2;
      const geometry = site.kind === 'barbedWire'
        ? heightfieldGeometry(state.terrain, { x: site.pos.x - width / 2, y: site.pos.y - depth / 2, width, height: depth }, 2).translate(-x, 0, -z)
        : drapedRingGeometry(state.terrain, site.pos, 0, .3).translate(-x, 0, -z);
      const ghost = new THREE.Mesh(geometry, this.material(0xd5b865, .8, true));
      ghost.position.set(x, 0, z); ghost.userData.siteId = site.id;
      ghost.userData.groundRingCenter = { ...site.pos }; ghost.userData.groundRingOffset = .08;
      ghost.name = site.kind === 'barbedWire' ? 'wire-construction' : 'construction-site-marker';
      this.updateGroundRing(ghost, 1); this.structureGroup.add(ghost);
    }
  }

  private makeUnit(unit: Unit): THREE.Group {
    const root = new THREE.Group(); root.userData.unitId = unit.id; root.userData.team = unit.team;
    root.userData.stance = unit.terrainCrawling ? 'prone' : unit.stance ?? 'standing'; root.userData.pinned = unit.pinned; root.userData.headlightsOn = unit.headlightsOn !== false;
    root.userData.backupRifle = usesBackupRifle(unit, getContent());
    root.userData.weaponId = equippedWeaponId(unit, getContent());
    const isVehicle = unit.role === 'vehicle' || unit.role === 'gun_truck' || unit.role === 'jeep_transport' || unit.role === 'troop_transport';
    const color = unit.tankCrew ? 0x66655a : new THREE.Color(unit.team === 'friendly' ? this.prefs.friendlyColor : this.prefs.enemyColor).getHex();
    const bodyMat = isVehicle ? this.material(0x626953) : this.uniformMaterial(color);
    if (isVehicle) {
      // Models face local -Z, the same axis used by infantry and path headings.
      const hull = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.55, .36, unit.role === 'vehicle' ? .9 : unit.role === 'jeep_transport' ? .92 : unit.role === 'troop_transport' ? 1.45 : 1.05)), bodyMat); hull.userData.joint = 'chassis'; hull.position.y = .23; hull.castShadow = true; hull.userData.aimTarget = true; root.add(hull);
      if (unit.role === 'vehicle') {
        const turretRoot = new THREE.Group(); turretRoot.name = 'vehicle-turret'; turretRoot.position.y = .48; root.add(turretRoot);
        const turret = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.2, .27, .18, 8)), this.material(0x4b5144)); turret.name = 'tank-turret'; turretRoot.add(turret);
        const barrelPivot = new THREE.Group(); barrelPivot.name = 'weapon-aim'; barrelPivot.position.set(0, .01, -.11); turretRoot.add(barrelPivot);
        const barrel = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.07, .07, .42)), this.material(0x30332c)); barrel.position.z = -.21; barrel.name = 'vehicle-weapon'; barrel.userData.weapon = true; barrel.userData.weaponLength = .42; barrelPivot.add(barrel);
        const mgPivot = new THREE.Group(); mgPivot.name = 'machine-gun-aim'; mgPivot.position.set(.18, .34, -.39); root.add(mgPivot);
        const mg = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.035, .035, .24)), this.material(0x292c28));
        mg.name = 'tank-machine-gun'; mg.position.z = -.12; mg.userData.weapon = true; mg.userData.weaponLength = .24; mgPivot.add(mg);
        TANK_COMPONENTS.forEach((component, index) => {
          const marker = new THREE.Mesh(this.modelGeometry(new THREE.RingGeometry(.63, .69, 8, 1, index * Math.PI * 2 / 3, Math.PI * .5)), this.basicMaterial(0xe4a052, .85));
          marker.name = `tank-damage-${component}`; marker.rotation.x = -Math.PI / 2; marker.position.y = .035; marker.visible = false; root.add(marker);
        });
      } else if (unit.role === 'jeep_transport') {
        const hood = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.5, .16, .28)), this.material(0x5c624d));
        hood.position.set(0, .39, -.32); root.add(hood);
        const windshield = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.46, .17, .025)), this.material(0x879d9d));
        windshield.position.set(0, .5, -.15); windshield.rotation.x = -.18; root.add(windshield);
        const bench = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.46, .05, .34)), this.material(0x3e4137));
        bench.position.set(0, .39, .1); root.add(bench);
        const spare = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.11, .11, .07, 8)), this.material(0x252a24));
        spare.rotation.x = Math.PI / 2; spare.position.set(0, .3, .49); root.add(spare);
        const passengers = new THREE.Group(); passengers.name = 'jeep-passengers';
        const seats = [[-.13, -.02], [.13, -.02], [-.13, .2], [.13, .2]];
        seats.forEach(([seatX, seatZ], index) => {
          const soldier = new THREE.Group(); soldier.name = `jeep-passenger-${index + 1}`;
          const torso = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.13, .17, .12)), this.material(0x696c58));
          torso.position.y = .47; soldier.add(torso);
          const helmet = new THREE.Mesh(this.modelGeometry(new THREE.SphereGeometry(.075, 6, 4)), this.material(0x414c3c));
          helmet.position.y = .61; soldier.add(helmet);
          soldier.position.set(seatX!, 0, seatZ!);
          soldier.visible = index < (unit.jeepPassengers?.length ?? 0);
          passengers.add(soldier);
        });
        root.add(passengers);
      } else if (unit.role === 'troop_transport') {
        const cab = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.54, .28, .4)), this.material(0x777c68));
        cab.name = 'transport-cab'; cab.position.set(0, .5, -.45); root.add(cab);
        const windshield = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.42, .12, .025)), this.material(0x879d9d));
        windshield.position.set(0, .54, -.66); root.add(windshield);
        for (const side of [-1, 1]) {
          const board = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.04, .2, .9)), this.material(0x6b6651));
          board.position.set(side * .28, .48, .22); root.add(board);
        }
        const tailgate = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.6, .2, .045)), this.material(0x6b6651));
        tailgate.position.set(0, .48, .68); root.add(tailgate);
        const passengers = new THREE.Group(); passengers.name = 'transport-passengers';
        for (let i = 0; i < 6; i++) {
          const soldier = new THREE.Group(); soldier.name = `transport-passenger-${i + 1}`;
          const body = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.12, .17, .12)), this.material(0x696c58));
          body.position.y = .47; soldier.add(body);
          const helmet = new THREE.Mesh(this.modelGeometry(new THREE.SphereGeometry(.075, 6, 4)), this.material(0x414c3c));
          helmet.position.y = .6; soldier.add(helmet);
          soldier.position.set(i % 2 === 0 ? -.14 : .14, 0, -.02 + Math.floor(i / 2) * .24); passengers.add(soldier);
        }
        passengers.visible = (unit.transport?.passengers ?? 0) > 0; root.add(passengers);
      } else {
        const cab = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.52, .25, .3)), this.material(0x777c68)); cab.position.set(0, .49, -.25); root.add(cab);
        const turretRoot = new THREE.Group(); turretRoot.name = 'vehicle-turret'; turretRoot.position.set(0, .48, .22); root.add(turretRoot);
        const gunPivot = new THREE.Group(); gunPivot.name = 'weapon-aim'; turretRoot.add(gunPivot);
        const gun = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.07, .07, .4)), this.material(0x292c28)); gun.position.z = -.2; gun.name = 'vehicle-weapon'; gun.userData.weapon = true; gun.userData.weaponLength = .4; gunPivot.add(gun);
      }
      for (const side of [-1, 1]) {
        if (unit.role === 'troop_transport' || unit.role === 'jeep_transport') {
          for (const axle of unit.role === 'jeep_transport' ? [-.32, .34] : [-.48, .12, .52]) {
            const wheel = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.13, .13, .1, 8)), this.material(0x252a24));
            wheel.userData.joint = 'wheel:' + side + ':' + axle; wheel.name = unit.role === 'jeep_transport' ? 'jeep-wheel' : 'transport-wheel'; wheel.rotation.z = Math.PI / 2; wheel.position.set(side * .32, .13, axle); root.add(wheel);
          }
        } else {
          const track = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.12, .23, 1.04)), this.material(0x30352f)); track.position.set(side * .31, .12, 0); track.userData.vehicleTrack = true; root.add(track);
          const ribs = this.cachedGeometry('tread-ribs', () => {
            const bars = Array.from({ length: 8 }, (_, i) => new THREE.BoxGeometry(.124, .018, .04).translate(0, 0, (i - 3.5) * .12));
            const merged = mergeGeometries(bars)!;
            bars.forEach(bar => bar.dispose());
            return merged;
          });
          const tread = new THREE.Mesh(ribs, this.material(0x494b3d));
          tread.userData.joint = 'tread:' + side;
          tread.userData.treads = true;
          tread.position.set(side * .31, .24, 0);
          root.add(tread);
        }
      }
      const lampZ = unit.role === 'vehicle' ? -.47 : unit.role === 'jeep_transport' ? -.46 : unit.role === 'troop_transport' ? -.75 : -.55;
      const lamps: THREE.Mesh[] = [];
      for (const side of [-1, 1]) {
        const light = new THREE.Mesh(this.modelGeometry(new THREE.SphereGeometry(.045, 6, 4)), this.headlightLamp(unit.headlightsOn !== false));
        light.position.set(side * .26, .29, lampZ);
        light.userData.headlightLamp = true;
        lamps.push(light);
        root.add(light);
      }
      root.userData.headlightLamps = lamps;
      if (!this.headlightBeamMaterial) {
        this.headlightBeamMaterial = headlightMaterial();
        this.sharedMaterials.push(this.headlightBeamMaterial);
      }
      const beamGeometry = this.cachedGeometry('headlight-ground', () => {
        const planes = [-1, 1].map(side => new THREE.PlaneGeometry(HEADLIGHT_BEAM.width, HEADLIGHT_BEAM.length)
          .translate(side * .26, 0, 0));
        const pair = mergeGeometries(planes)!;
        planes.forEach(plane => plane.dispose());
        return pair.rotateX(-Math.PI / 2);
      });
      const beams = new THREE.Mesh(beamGeometry, this.headlightBeamMaterial);
      beams.position.set(0, .025, lampZ - HEADLIGHT_BEAM.length / 2);
      beams.userData.headlightBeam = true;
      beams.visible = false;
      root.add(beams);
      root.userData.selected = false;
      return root;
    }
    const stance = unit.terrainCrawling ? 'prone' : unit.stance ?? 'standing';
    const prone = stance === 'prone';
    const crouch = stance === 'crouching' ? .75 : stance === 'prone' ? .42 : 1;
    const torso = new THREE.Mesh(this.infantryPart('jacket'), bodyMat);
    torso.position.set(0, .39 * crouch, 0);
    torso.castShadow = true;
    torso.userData.aimTarget = true;
    torso.userData.joint = 'torso';
    if (prone) {
      torso.rotation.x = -Math.PI / 2;
      torso.scale.y = 1.25;
      torso.position.set(0, .13, .02);
    } else if (stance === 'crouching') {
      torso.rotation.x = -.28;
      torso.position.z = -.02;
    }
    const head = new THREE.Mesh(this.infantryPart('face'),
      this.uniformMaterial(unit.team === 'friendly' ? 0xcbab84 : 0xbc977b));
    head.userData.joint = 'head';
    head.position.set(0, .63 * crouch, stance === 'crouching' ? -.078 : -.025);
    if (prone) head.position.set(0, .14, -.22);
    root.add(torso, head);
    const officer = unit.role === 'officer' || unit.role === 'field_officer' || unit.role === 'supply_officer';
    if (!unit.tankCrew && !officer && unit.role !== 'infiltrator') {
      // A broad rim keeps the team tint visible from the overhead camera.
      const helmet = new THREE.Mesh(this.infantryPart('helmet'),
        unit.role === 'medic' ? this.uniformMaterial(0xe5e1c9) : bodyMat);
      helmet.name = 'helmet'; helmet.userData.joint = 'helmet';
      helmet.position.copy(head.position); helmet.position.y += .018;
      if (unit.role === 'sniper' || unit.role === 'sharpshooter') helmet.scale.set(1.18, .72, 1.18);
      root.add(helmet);
    }
    const bent = stance === 'crouching';
    const trousers = this.infantryPart('trousers', bent);
    const sleeve = this.infantryPart('sleeve');
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(trousers, this.uniformMaterial(0xffffff));
      leg.position.set(side * .058, .16 * crouch, bent ? .038 : .012);
      leg.scale.y = crouch;
      leg.userData.strideSide = side;
      leg.userData.joint = 'leg:' + side;
      const arm = new THREE.Mesh(sleeve, bodyMat);
      arm.userData.armSide = side;
      arm.userData.joint = 'arm:' + side;
      arm.position.set(side * .094, .42 * crouch, bent ? -.137 : -.088);
      arm.rotation.set(1.09, side * .36, 0, 'YXZ');
      if (prone) {
        leg.rotation.x = -Math.PI / 2;
        leg.scale.y = 1;
        leg.position.set(side * .065, .082, .29);
        arm.rotation.x = Math.PI / 2;
        arm.position.set(side * .14, .071, -.214);
        arm.scale.y = 1.15;
        arm.rotation.y = side * .25;
      }
      root.add(leg, arm);
    }
    const bazooka = (unit.team === 'friendly' && unit.role === 'at' && !root.userData.backupRifle) || unit.role === 'at_infantry';
    const weaponId = equippedWeaponId(unit, getContent());
    const sten = weaponId === 'sten';
    const smg = ['sten', 'm3', 'thompson', 'smg'].includes(weaponId ?? '');
    const crew = crewTuning(unit);
    const flame = weaponId === 'flamethrower';
    const weaponLength = flame ? .42 : weaponId === 'rifle_grenade' ? .4 : unit.role === 'at_gun' ? 1.05 : crew ? .6 : bazooka ? .68 : smg ? .23 : unit.tankCrew ? .13 : unit.role === 'mg' ? .35 : .26;
    const weaponPivot = new THREE.Group(); weaponPivot.name = 'weapon-aim';
    weaponPivot.position.set(bazooka ? .12 : .02, crew ? .28 : prone ? .14 : (bazooka ? .52 : .4) * crouch, bazooka ? .12 : (prone ? -.4 : -.25) + weaponLength / 2); root.add(weaponPivot);
    // Rotate the geometry so the launch tube keeps the same local -Z aiming
    // and muzzle axis as other weapons, including while posed or recoiling.
    const weaponGeometry = unit.role === 'at_gun' ? new THREE.CylinderGeometry(.045, .065, weaponLength, 8).rotateX(Math.PI / 2)
      : bazooka ? new THREE.CylinderGeometry(.047, .047, weaponLength, 10, 1, true).rotateX(Math.PI / 2)
      : sten ? new THREE.CylinderGeometry(.022, .022, weaponLength, 8).rotateX(Math.PI / 2)
      : new THREE.BoxGeometry(.045, .045, weaponLength);
    const weapon = new THREE.Mesh(this.modelGeometry(weaponGeometry), this.material(bazooka ? 0x62684b : unit.role === 'medic' ? 0x7c7b68 : 0x252823)); weapon.position.z = -weaponLength / 2; weapon.name = 'infantry-weapon'; weapon.userData.weapon = true; weapon.userData.weaponLength = weaponLength; weaponPivot.add(weapon);
    if (root.userData.backupRifle) weapon.userData.weaponId = 'rifle';
    if (unit.role === 'mortar_team') {
      weapon.visible = false;
      const tube = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.045, .055, .6, 8)), this.material(0x454b3b));
      tube.name = 'enemy-mortar-tube'; tube.rotation.x = -.55; tube.position.set(.2, .27, -.18); root.add(tube);
      const plate = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.16, .16, .035, 8)), this.material(0x353c30));
      plate.name = 'enemy-mortar-baseplate'; plate.position.set(.2, .02, -.04); root.add(plate);
    }
    if (unit.role === 'flamethrower') {
      for (const side of [-1, 1]) {
        const tank = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.065, .065, .3, 8)), this.material(0x6b7047));
        tank.name = 'flamethrower-fuel-tank'; tank.position.set(side * .075, prone ? .2 : .4 * crouch, prone ? .1 : .16);
        if (prone) tank.rotation.x = Math.PI / 2;
        root.add(tank);
      }
    }
    if (weaponId === 'rifle_grenade') {
      const grenade = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.028, .028, .1, 6).rotateX(Math.PI / 2)), this.material(0x77794e));
      grenade.name = 'rifle-grenade'; grenade.position.z = -weaponLength / 2; weapon.add(grenade);
    }
    if (sten) {
      weapon.userData.weaponId = 'sten';
      const magazine = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.13, .025, .04)), this.material(0x343a34));
      magazine.name = 'sten-side-magazine'; magazine.position.set(-.08, 0, .025); weapon.add(magazine);
      const stock = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.055, .055, .015)), this.material(0x343a34));
      stock.name = 'sten-stock'; stock.position.z = weaponLength / 2; weapon.add(stock);
    }
    weapon.userData.weaponId = weaponId;
    if (weaponId === 'bren' || weaponId === 'm3' || weaponId === 'thompson') {
      const magazine = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.035, .12, .05)), this.material(0x343a34));
      magazine.name = `${weaponId}-magazine`; magazine.position.set(0, weaponId === 'bren' ? .08 : -.08, -.015); weapon.add(magazine);
    }
    if (unit.tankCrew) {
      weapon.userData.weaponId = 'crew_pistol';
      const cap = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.105, .115, .045, 7)), this.material(0x242c29));
      cap.name = 'tank-crew-cap'; cap.userData.joint = 'helmet'; cap.position.copy(head.position); cap.position.y += .075; root.add(cap);
    }
    if (bazooka) {
      weapon.userData.weaponId = 'at';
      for (const end of [-1, 1]) {
        const rim = new THREE.Mesh(this.modelGeometry(new THREE.TorusGeometry(.044, .009, 4, 10)), this.material(0x454c38));
        rim.name = end < 0 ? 'bazooka-muzzle' : 'bazooka-breech'; rim.position.z = end * weaponLength / 2; weapon.add(rim);
        const opening = new THREE.Mesh(this.modelGeometry(new THREE.CircleGeometry(.036, 10)), this.material(0x191e17));
        opening.position.z = end * (weaponLength / 2 - .02); if (end < 0) opening.rotation.y = Math.PI; weapon.add(opening);
      }
      const grip = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.04, .12, .055)), this.material(0x493e2d));
      grip.name = 'bazooka-grip'; grip.position.set(0, -.09, .07); weapon.add(grip);
      const sight = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.018, .07, .04)), this.material(0x454c38));
      sight.position.set(-.05, .06, -.17); weapon.add(sight);
    }
    if (unit.role === 'medic' || unit.role === 'engineer' || unit.role === 'radio_engineer' || unit.role === 'observer' || unit.role === 'sniper') {
      const pack = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.21, .23, .14)), this.material(unit.role === 'medic' ? 0xe5e1c9 : 0x4f503e));
      pack.name = 'field-pack';
      pack.position.set(unit.role === 'medic' ? .09 : 0, prone ? .25 : .39 * crouch, prone ? .05 : .15);
      if (prone) pack.rotation.x = Math.PI / 2;
      if (unit.role === 'sniper') pack.scale.set(.75, 1, .8);
      root.add(pack);
    }
    if (unit.role === 'sapper') {
      const chargePack = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.23, .22, .14)), this.material(0x9b7750));
      chargePack.name = 'sapper-demolition-pack'; chargePack.position.set(0, .37, .19); root.add(chargePack);
      for (const side of [-1, 1]) {
        const tool = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.035, .29, .035)), this.material(0xb5af91));
        tool.name = 'wire-cutters'; tool.position.set(.13, .37, .17); tool.rotation.z = side * .32; root.add(tool);
      }
    }
    if (officer) {
      const cap = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.145, .12, .065, 8)), this.material(0x423d30));
      cap.name = 'officer-cap'; cap.userData.joint = 'helmet'; cap.scale.z = 1.2;
      cap.position.copy(head.position); cap.position.y += .078; cap.position.z -= .03; root.add(cap);
    }
    if (unit.role === 'supply_officer') {
      const crate = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.2, .24, .14)), this.material(0x8a794d));
      crate.name = 'grenade-supply-pack'; crate.position.set(0, prone ? .18 : .4 * crouch, prone ? .08 : .15); root.add(crate);
    }
    if (weaponId === 'sniper' || weaponId === 'enemy_sniper') { const optic = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.018, .018, .18, 6)), this.material(0x252823)); optic.rotation.x = Math.PI / 2; optic.position.set(0, .04, -weaponLength / 2 + .01); weaponPivot.add(optic); }
    if (unit.role === 'radio_engineer' || unit.role === 'observer') { const aerial = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.012, .012, .42, 4)), this.material(0x8d8a72)); aerial.position.set(.08, prone ? .48 : .39 * crouch + .3, prone ? .05 : .15); root.add(aerial); }
    if (unit.role === 'scout') {
      const binoculars = new THREE.Group(); binoculars.name = 'scout-binoculars';
      for (const side of [-1,1]) {
        const lens = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.035,.035,.12,6)), this.material(0x282d24));
        lens.rotation.x = Math.PI/2; lens.position.set(side*.04,.47,-.15); binoculars.add(lens);
      }
      root.add(binoculars);
    }
    if (unit.role === 'infiltrator') {
      const hood = new THREE.Mesh(this.modelGeometry(new THREE.SphereGeometry(.12,7,5)), this.material(0x555b36));
      hood.name = 'infiltrator-camouflage'; hood.userData.joint = 'helmet'; hood.scale.set(1,.7,1); hood.position.copy(head.position); hood.position.y += .05; root.add(hood);
    }
    if (crewTuning(unit)) {
      const mount = new THREE.Group(); mount.name = 'crew-mount';
      const cannon = unit.role === 'at_gun';

      for (const side of [-1,1]) {
        const leg = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.035,.035,.65)),this.material(0x424a36));
        leg.position.set(side*.15,.1,-.2); leg.rotation.y=side*.4; mount.add(leg);
        if (cannon) {
          const wheel = new THREE.Mesh(this.modelGeometry(new THREE.CylinderGeometry(.2,.2,.09,10).rotateZ(Math.PI/2)),this.material(0x252822));
          wheel.position.set(side*.32,.2,-.2); mount.add(wheel);
        }
      }
      if (cannon) {
        const shield = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(.72,.42,.055)),this.material(0x626b49));
        shield.name = 'at-gun-shield'; shield.position.set(0,.36,-.28); mount.add(shield);
      }
      root.add(mount);
    }
    const pinnedMarker = new THREE.Mesh(this.modelGeometry(new THREE.ConeGeometry(.08, .13, 4)), this.material(0xe5c852));
    pinnedMarker.position.set(0, .88 * crouch, 0);
    pinnedMarker.visible = unit.pinned;
    pinnedMarker.userData.pinnedMarker = true;
    root.add(pinnedMarker);
    const proxy = new THREE.Mesh(this.modelGeometry(new THREE.SphereGeometry(.33, 6, 5)), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    proxy.visible = false; // Raycaster still intersects hidden input proxies.
    proxy.position.y = isVehicle ? .26 : .38; proxy.userData.unitId = unit.id; proxy.userData.team = unit.team; root.add(proxy);
    return root;
  }

  private unitMarker(unit: Unit, root: THREE.Group): void {
    // A quiet ground crescent marks wounds without hovering over the soldier.
    // Its size stays fixed; healthy units have no health marker at all.
    const radius = unit.role === 'troop_transport' ? .7 : unit.role === 'vehicle' || unit.role === 'gun_truck' || unit.role === 'jeep_transport' ? .55 : .26;
    const health = new THREE.Mesh(this.modelGeometry(new THREE.RingGeometry(radius, radius + .035, 20, 1, Math.PI, Math.PI * .8)), this.basicMaterial(0xb99864, .5));
    health.rotation.x = -Math.PI / 2;
    health.position.y = .035;
    health.visible = false;
    health.userData.healthIndicator = true;
    root.add(health);
  }

  private updateUnits(state: SimState, alpha: number, selection: readonly number[], dt: number): void {
    const detail = this.camera.zoom > 1.15 && this.prefs.graphics !== 'low';
    if (this.infantryDetail !== detail) {
      this.infantryDetail = detail;
      for (const setDetail of this.infantryDetailSetters) setDetail(detail);
    }
    const unitsById = new Map(state.units.map((unit) => [unit.id, unit]));
    const night = dayNightAtTick(state.ticks, state.dayNightStartTick).night;
    const infantry = state.bunkers.length > 0 || state.mortarPits.length > 0
      ? state.units.filter((unit) => unit.team === 'friendly' && unit.health > 0 && unit.role !== 'vehicle' && unit.role !== 'gun_truck' && unit.role !== 'jeep_transport' && unit.aboardJeepId === undefined).sort((a, b) => a.id - b.id)
      : [];
    const below = new Set(state.units.filter((unit) => unit.health > 0 && !unit.dead && unit.bridgePosition?.level === 'under').map((unit) => unit.bridgePosition!.key));
    for (const group of this.structureGroup.children) if (group.userData.bridgeKey) {
      const deck = group.children.find((child) => child.userData.bridgeDeck) as THREE.Mesh | undefined;
      if (deck) {
        const material = deck.material as THREE.MeshStandardMaterial;
        material.opacity = below.has(group.userData.bridgeKey) ? .3 : 1;
        material.depthWrite = material.opacity === 1;
      }
    }
    const live = new Set<number>();
    const selected = new Set(selection);
    for (const [id, aim] of this.firingAims) if (aim.expiresAt <= this.effectTime) this.firingAims.delete(id);
    const latestShots = new Map(this.pendingTracers.map((event) => [event.shooterId, event]));
    this.unitHitTargets.length = 0;
    for (const unit of state.units) {
      if (unit.dead || unit.health <= 0 || unit.crossed) continue;
      if (unit.aboardJeepId !== undefined) {
        const hidden = this.unitViews.get(unit.id);
        if (hidden) hidden.visible = false;
        live.add(unit.id);
        continue;
      }
      const concealed = unit.team === 'enemy' && ['infiltrator','sharpshooter'].includes(unit.role)
        && (unit.detectedUntil ?? 0) <= state.ticks && (unit.revealedUntil ?? 0) <= state.ticks;
      if (concealed) { const hidden = this.unitViews.get(unit.id); if (hidden) hidden.visible = false; live.add(unit.id); continue; }
      live.add(unit.id);
      let root = this.unitViews.get(unit.id);
      if (!root) { root = this.makeUnit(unit); this.unitViews.set(unit.id, root); this.unitMarker(unit, root); this.unitGroup.add(root); }
      if (root.userData.weaponId !== equippedWeaponId(unit, getContent()) || root.userData.stance !== (unit.terrainCrawling ? 'prone' : unit.stance ?? 'standing') || root.userData.backupRifle !== usesBackupRifle(unit, getContent())) {
        const facing = root.userData.facing;
        const previousMotion = this.motion.get(root);
        this.unitGroup.remove(root); this.clearGroup(root, true, false);
        root = this.makeUnit(unit); this.unitViews.set(unit.id, root); this.unitMarker(unit, root); this.unitGroup.add(root);
        this.motion.set(root, new UnitMotion(root, previousMotion));
        root.userData.facing = facing;
      }
      if (root.userData.pinned !== unit.pinned) {
        root.userData.pinned = unit.pinned;
        const marker = root.children.find((child) => child.userData.pinnedMarker);
        if (marker) marker.visible = unit.pinned;
      }
      const headlightsOn = unit.headlightsOn !== false;
      if (root.userData.headlightsOn !== headlightsOn) {
        root.userData.headlightsOn = headlightsOn;
        const lamps = root.userData.headlightLamps as THREE.Mesh[] | undefined;
        if (lamps) for (const lamp of lamps) lamp.material = this.headlightLamp(headlightsOn);
      }
      const warning = unit.suppression > 20 || unit.morale < 40;
      let warn = root.userData.warningMarker as THREE.Mesh | undefined;
      if (warning && warn === undefined) {
        warn = new THREE.Mesh(this.modelGeometry(new THREE.SphereGeometry(.055, 6, 4)), this.material(unit.pinned ? 0xe4c343 : 0xd58e45));
        warn.position.set(.18, .99, 0);
        warn.userData.warningMarker = true;
        root.add(warn);
        root.userData.warningMarker = warn;
      }
      if (warn !== undefined) {
        warn.visible = warning;
        const warnMaterial = this.material(unit.pinned ? 0xe4c343 : 0xd58e45);
        if (warn.material !== warnMaterial) warn.material = warnMaterial;
      }
      const visual = this.visualPosition(unit, state, alpha, infantry);
      const interpX = unit.prevPos.x + (unit.pos.x - unit.prevPos.x) * alpha;
      const interpY = unit.prevPos.y + (unit.pos.y - unit.prevPos.y) * alpha;
      const [x, , z] = this.groundWorld(visual.x, visual.y);
      this.placeOnGround(root, x, unitBuildingHeight(state.terrain, { ...unit, pos: visual }) * WORLD_UNITS_PER_PIXEL, z);
      let facing: number = root.userData.facing ?? (unit.team === 'friendly' ? -Math.PI / 2 : Math.PI / 2);
      if (unit.buildingPosition) facing = { north: -Math.PI / 2, east: 0, south: Math.PI / 2, west: Math.PI }[positionFacing(unit.buildingPosition)];
      const target = unit.targetId !== null ? unitsById.get(unit.targetId) : undefined;
      const contact = night && unit.path.length === 0 ? latestNightContact(unit, state.ticks) : undefined;
      const vehicle = unit.role === 'vehicle' || unit.role === 'gun_truck' || unit.role === 'jeep_transport' || unit.role === 'troop_transport';
      if (unit.role === 'jeep_transport') {
        const seated = root.getObjectByName('jeep-passengers');
        if (seated) seated.children.forEach((child, index) => { child.visible = index < (unit.jeepPassengers?.length ?? 0); });
      }
      const passengers = root.getObjectByName('transport-passengers');
      if (passengers) passengers.visible = (unit.transport?.passengers ?? 0) > 0;
      if (unit.role === 'vehicle') this.updateTankDamage(root, unit);
      const shot = latestShots.get(unit.id), firingAim = this.firingAims.get(unit.id);
      const movedX = unit.pos.x - unit.prevPos.x, movedY = unit.pos.y - unit.prevPos.y;
      if (unit.tankDamage?.tracks) { /* Immobilized hulls retain their heading while working weapons aim. */ }
      else if (vehicle && Math.hypot(movedX, movedY) > .001) facing = Math.atan2(movedY, movedX);
      else if (vehicle && unit.path.length > 0) facing = Math.atan2(unit.path[0]!.y - unit.pos.y, unit.path[0]!.x - unit.pos.x);
      else if (shot) facing = Math.atan2(shot.to.y - unit.pos.y, shot.to.x - unit.pos.x);
      else if (firingAim) facing = firingAim.bodyFacing;
      else if (target) facing = Math.atan2(target.pos.y - unit.pos.y, target.pos.x - unit.pos.x);
      else if (contact) facing = Math.atan2(contact.pos.y - unit.pos.y, contact.pos.x - unit.pos.x);
      else if (unit.path.length > 0) facing = Math.atan2(unit.path[0]!.y - interpY, unit.path[0]!.x - interpX);
      // Resting soldiers retain their facing. A separation nudge around the old
      // destination must not spin them toward that point every other tick.
      if (unit.deployment && unit.path.length === 0) facing = unit.deployment.facing;
      root.userData.facing = facing;
      root.rotation.y = -facing - Math.PI / 2;
      const aheadX = visual.x + Math.cos(facing) * 4, aheadY = visual.y + Math.sin(facing) * 4;
      const bridge = unit.bridgePosition?.level === 'deck' ? state.terrain.bridges?.find((candidate) => bridgeKey(candidate) === unit.bridgePosition!.key) : undefined;
      const surfaceHeight = (sx: number, sy: number) => bridge
        ? (elevationAt(state.terrain, bridge.x, bridge.y) + bridgeDeckHeight(bridge, { x: sx, y: sy })) * WORLD_UNITS_PER_PIXEL : this.groundHeight(sx, sy);
      const pitch = Math.atan2(surfaceHeight(aheadX, aheadY) - surfaceHeight(visual.x, visual.y), 4 * WORLD_UNITS_PER_PIXEL);
      const rightX = visual.x - Math.sin(facing) * 4, rightY = visual.y + Math.cos(facing) * 4;
      const roll = Math.atan2(surfaceHeight(rightX, rightY) - surfaceHeight(visual.x, visual.y), 4 * WORLD_UNITS_PER_PIXEL);
      root.rotation.set(THREE.MathUtils.clamp(pitch, -.7, .7), root.rotation.y, THREE.MathUtils.clamp(roll, -.7, .7), 'YXZ');
      if (unit.buildingPosition) root.rotation.set(0, root.rotation.y, 0);
      // Keep garrisons locatable when a roof hides the far-side window.
      let garrisonMarker = root.children.find((child) => child.userData.garrisonMarker);
      if (!garrisonMarker && unit.buildingPosition) {
        const marker = new THREE.Mesh(this.modelGeometry(new THREE.RingGeometry(.12, .18, 4)), new THREE.MeshBasicMaterial({ color: new THREE.Color(unit.team === 'friendly' ? this.prefs.friendlyColor : this.prefs.enemyColor).getHex(), depthTest: false, depthWrite: false, transparent: true, opacity: .85 }));
        marker.rotation.x = -Math.PI / 2; marker.position.y = .85; marker.renderOrder = 8; marker.userData.garrisonMarker = true; root.add(marker); garrisonMarker = marker;
      }
      if (garrisonMarker) garrisonMarker.visible = unit.buildingPosition !== undefined;
      root.visible = true;
      const mount = root.getObjectByName('crew-mount');
      if (mount) mount.visible = unit.path.length === 0 && (unit.deployment?.packingTicks ?? 0) === 0;
      root.userData.team = unit.team;
      // Ground proxy uses the stable root anchor; selection fallback remains simulation-side.
      const proxy = root.children.find((child) => child.userData.unitId === unit.id);
      if (proxy) this.unitHitTargets.push(proxy);
      let pose = this.motion.get(root);
      if (!pose) { pose = new UnitMotion(root); this.motion.set(root, pose); }
      pose.update(root, unit, vehicle, Math.hypot(movedX, movedY) > .001, this.effectTime, dt,
        this.infantryDetail, this.prefs.reducedMotion);
      const weapon = root.getObjectByName('vehicle-weapon') ?? root.getObjectByName('infantry-weapon');
      // Slide recoil along the barrel so it never replaces the aiming pitch.
      if (weapon) weapon.position.z = -(weapon.userData.weaponLength as number) / 2 + (unit.burstRemaining > 0 ? (1 + Math.sin(this.effectTime * 60)) * .008 : 0);
      const beam = root.children.find((child) => child.userData.headlightBeam);
      if (beam) beam.visible = this.isNight && unit.headlightsOn !== false;
      const health = root.children.find((child) => child.userData.healthIndicator) as THREE.Mesh | undefined;
      const maxHealth = unit.tankCrew ? CONFIG.armoredVehicle.crew.health : unitDef(getContent(), unit.role, unit.team).health;
      if (health) {
        const critical = unit.health / maxHealth < .3;
        health.visible = unit.health < maxHealth;
        health.material = this.basicMaterial(critical ? 0xb86a52 : 0xb99864, critical ? .7 : .5);
      }
    }
    for (const [id, root] of this.unitViews) if (!live.has(id)) { this.unitGroup.remove(root); this.clearGroup(root, true, false); this.unitViews.delete(id); }
    for (const id of this.firingAims.keys()) if (!live.has(id)) this.firingAims.delete(id);
    // Pose every unit first; aim at this frame's interpolated body positions.
    for (const unit of state.units) {
      const root = this.unitViews.get(unit.id);
      if (!root) continue;
      const shot = latestShots.get(unit.id), firingAim = this.firingAims.get(unit.id);
      if (shot) { this.aimWeaponAt(root, this.shotTargetWorld(shot), this.isTankMachineGunShot(root, shot)); continue; }
      if (firingAim) { this.aimWeaponAlong(root, firingAim.direction, firingAim.secondary); continue; }
      const turret = root.getObjectByName('vehicle-turret');
      const weaponPivot = root.getObjectByName('weapon-aim');
      const targetRoot = unit.targetId === null ? undefined : this.unitViews.get(unit.targetId);
      const targetBody = targetRoot?.children.find((child) => child.userData.aimTarget);
      if (targetBody) {
        const targetPoint = targetBody.getWorldPosition(new THREE.Vector3());
        this.aimWeaponAt(root, targetPoint);
        this.aimWeaponAt(root, targetPoint, true);
      } else {
        const contact = night && unit.path.length === 0 ? latestNightContact(unit, state.ticks) : undefined;
        if (contact) this.aimWeaponAt(root, new THREE.Vector3(...simulationToWorld(contact.pos.x, contact.pos.y, contact.height * WORLD_UNITS_PER_PIXEL, this.fieldBounds)));
        else {
          if (!root.userData.turretDisabled) { turret?.rotation.set(0, 0, 0); weaponPivot?.rotation.set(0, 0, 0); }
          if (!root.userData.machineGunDisabled) root.getObjectByName('machine-gun-aim')?.rotation.set(0, 0, 0);
        }
      }
    }
    // Selection rings are rebuilt only when selection changes.
    for (const [id, root] of this.unitViews) {
      const changed = root.userData.selected !== selected.has(id);
      root.userData.selected = selected.has(id);
      const old = root.children.find((o) => o.userData.selectionRing === true);
      if (changed && old) { root.remove(old); const mesh = old as THREE.Mesh; mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }
      if (changed && selected.has(id)) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(.4, this.prefs.strongOutlines ? .48 : .445, 32), new THREE.MeshBasicMaterial({ color: this.prefs.friendlyColor, transparent: true, opacity: 1, depthTest: !this.prefs.strongOutlines, depthWrite: false, toneMapped: false }));
        ring.geometry.rotateX(-Math.PI / 2); ring.renderOrder = 100; ring.userData.selectionRing = true;
        ring.userData.flatPositions = new Float32Array((ring.geometry.getAttribute('position') as THREE.BufferAttribute).array); root.add(ring);
      }
      const ring = root.children.find((o) => o.userData.selectionRing === true) as THREE.Mesh | undefined;
      const unit = unitsById.get(id);
      if (ring && unit) {
        const positions = ring.geometry.getAttribute('position');
        const flat = ring.userData.flatPositions as Float32Array;
        // Building and bridge occupants use the raised surface beneath their feet.
        const raised = unit.buildingPosition || unit.bridgePosition?.level === 'deck';
        root.updateWorldMatrix(true, false);
        const inverse = root.matrixWorld.clone().invert();
        const center = root.getWorldPosition(new THREE.Vector3());
        for (let i = 0; i < positions.count; i++) {
          const dx = flat[i * 3]!, dz = flat[i * 3 + 2]!;
          if (raised) positions.setXYZ(i, dx, .03, dz);
          else {
            const sx = (center.x + dx) / WORLD_UNITS_PER_PIXEL + this.fieldBounds.width / 2;
            const sy = (center.z + dz) / WORLD_UNITS_PER_PIXEL + this.fieldBounds.height / 2;
            const local = new THREE.Vector3(center.x + dx, this.groundHeight(sx, sy) + .055, center.z + dz).applyMatrix4(inverse);
            positions.setXYZ(i, local.x, local.y, local.z);
          }
        }
        positions.needsUpdate = true; ring.geometry.computeBoundingSphere();
      }
    }
  }

  private isNight = false;

  private updateTankDamage(root: THREE.Group, unit: Unit): void {
    root.userData.turretDisabled = unit.tankDamage?.turret === true;
    root.userData.machineGunDisabled = unit.tankDamage?.machineGun === true;
    for (const component of TANK_COMPONENTS) {
      const marker = root.getObjectByName(`tank-damage-${component}`);
      if (marker) marker.visible = unit.tankDamage?.[component] === true;
    }
    for (const track of root.children.filter((child) => child.userData.vehicleTrack)) {
      (track as THREE.Mesh).material = this.material(unit.tankDamage?.tracks ? 0x302a24 : 0x30352f);
    }
    const turret = root.getObjectByName('tank-turret') as THREE.Mesh | undefined;
    if (turret) turret.material = this.material(unit.tankDamage?.turret ? 0x302a24 : 0x4b5144);
    if (unit.tankDamage?.turret) {
      root.getObjectByName('vehicle-turret')?.rotation.set(0, 0, 0);
      root.getObjectByName('weapon-aim')?.rotation.set(-.22, 0, 0);
    }
    const machineGun = root.getObjectByName('tank-machine-gun') as THREE.Mesh | undefined;
    if (machineGun) machineGun.material = this.material(unit.tankDamage?.machineGun ? 0x302a24 : 0x292c28);
    if (unit.tankDamage?.machineGun) root.getObjectByName('machine-gun-aim')?.rotation.set(-.35, 0, 0);
  }

  private isTankMachineGunShot(root: THREE.Group, shot: RenderShot): boolean {
    return root.getObjectByName('tank-machine-gun') !== undefined && shot.weapon === getContent().weapons.tank_mg?.name;
  }

  private aimWeaponAt(root: THREE.Group, target: THREE.Vector3, secondary = false): void {
    if (secondary ? root.userData.machineGunDisabled : root.userData.turretDisabled) return;
    const turret = secondary ? undefined : root.getObjectByName('vehicle-turret');
    const pivot = root.getObjectByName(secondary ? 'machine-gun-aim' : 'weapon-aim');
    if (turret) aimGunAtWorld(turret, target, true);
    if (pivot) aimGunAtWorld(pivot, target);
  }

  private aimWeaponAlong(root: THREE.Group, direction: THREE.Vector3, secondary = false): void {
    if (secondary ? root.userData.machineGunDisabled : root.userData.turretDisabled) return;
    const turret = secondary ? undefined : root.getObjectByName('vehicle-turret');
    const pivot = root.getObjectByName(secondary ? 'machine-gun-aim' : 'weapon-aim');
    if (turret) aimGunAtWorld(turret, turret.getWorldPosition(new THREE.Vector3()).add(direction), true);
    if (pivot) aimGunAtWorld(pivot, pivot.getWorldPosition(new THREE.Vector3()).add(direction));
  }

  private shotTargetWorld(event: RenderShot): THREE.Vector3 {
    const targetRoot = event.targetId === null ? undefined : this.unitViews.get(event.targetId);
    const body = targetRoot?.children.find((child) => child.userData.aimTarget);
    if (body) return body.getWorldPosition(new THREE.Vector3());
    const point = new THREE.Vector3(...this.groundWorld(event.to.x, event.to.y, .26));
    if (event.lastTargetHeight !== undefined) point.y = event.lastTargetHeight;
    return point;
  }

  private visualPosition(unit: Unit, state: SimState, alpha: number, infantry: readonly Unit[]): Vec2 {
    const pos = { x: unit.prevPos.x + (unit.pos.x - unit.prevPos.x) * alpha, y: unit.prevPos.y + (unit.pos.y - unit.prevPos.y) * alpha };
    if (unit.buildingPosition) return pos;
    if (unit.team !== 'friendly' || unit.role === 'vehicle' || unit.role === 'gun_truck' || unit.role === 'jeep_transport' || unit.role === 'troop_transport' || unit.aboardJeepId !== undefined) return pos;
    const bunkerSlots: readonly Vec2[] = [{ x: 0, y: 0 }, { x: -5, y: -3 }, { x: 5, y: -3 }, { x: -5, y: 4 }, { x: 5, y: 4 }, { x: 0, y: 7 }];
    for (const bunker of state.bunkers) {
      const occupants = infantry.filter((candidate) => Math.hypot(candidate.pos.x - bunker.pos.x, candidate.pos.y - bunker.pos.y) <= CONFIG.bunker.occupyRadius);
      const index = occupants.findIndex((candidate) => candidate.id === unit.id);
      if (index >= 0) { const slot = bunkerSlots[index % bunkerSlots.length]!; return { x: bunker.pos.x + slot.x, y: bunker.pos.y + slot.y }; }
    }
    const mortarSlots: readonly Vec2[] = [{ x: 0, y: 0 }, { x: -5, y: 0 }, { x: 5, y: 0 }, { x: 0, y: -5 }];
    if (unit.role === 'mortarman') for (const pit of state.mortarPits) {
      const occupants = infantry.filter((candidate) => candidate.role === 'mortarman' && Math.hypot(candidate.pos.x - pit.pos.x, candidate.pos.y - pit.pos.y) <= CONFIG.mortarPit.occupyRadius);
      const index = occupants.findIndex((candidate) => candidate.id === unit.id);
      if (index >= 0) { const slot = mortarSlots[index % mortarSlots.length]!; return { x: pit.pos.x + slot.x, y: pit.pos.y + slot.y }; }
    }
    return pos;
  }

  private drawZones(state: SimState): void {
    if ((state.runMode === 'operation' || state.runMode === 'assault') && !state.endless && !state.sectorCaptured && operationSector(state).holdSeconds) {
      const target = operationTarget(state);
      const radius = OPERATION_RADIUS * WORLD_UNITS_PER_PIXEL;
      const ring = new THREE.Mesh(drapedRingGeometry(state.terrain, target, radius - .06, radius), this.basicMaterial(0xffd36b, .9));
      ring.name = 'operation-capture-zone';
      this.zoneGroup.add(ring);
    }
    const metrics = battlefieldMetrics(state.terrain);
    const zones: Array<{ x: number; y: number; w: number; h: number; c: number }> = [
      { x: metrics.width / 2, y: metrics.deploymentZone.yMax, w: metrics.width, h: metrics.deploymentZone.yMax - metrics.deploymentZone.yMin, c: 0x566948 },
    ];
    for (const zone of zones) {
      const [x, , z] = this.groundWorld(zone.x, zone.y);
      const geom = new THREE.EdgesGeometry(new THREE.PlaneGeometry(zone.w * WORLD_UNITS_PER_PIXEL, zone.h * WORLD_UNITS_PER_PIXEL));
      const line = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: zone.c, transparent: true, opacity: .65 }));
      line.position.y = .024;
      line.rotation.x = -Math.PI / 2;
      line.position.x += x; line.position.z += z;
      this.zoneGroup.add(line);
    }
    const lineY = this.groundWorld(metrics.lineY, 0, .022);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(metrics.width * WORLD_UNITS_PER_PIXEL, .03), this.material(0xd0a75b, .8, true)); band.rotation.x = -Math.PI / 2; band.position.set(0, .022, lineY[2]); this.zoneGroup.add(band);
    if (state.scheduler.phase === 'crossing' || state.scheduler.phase === 'advance') {
      const north = new THREE.Mesh(new THREE.PlaneGeometry(40, .08), this.material(0xd9d4ab, .7, true)); north.rotation.x = -Math.PI / 2; north.position.set(0, .024, -14.1); this.zoneGroup.add(north);
    }
    this.zoneKey = `${state.scheduler.phase}:${state.sectorCaptured}`;
  }

  private updateWeather(weather: WeatherKind, time: CelestialState, dt: number, tick: number): void {
    const { darkness, night } = time;
    this.isNight = night;
    const weatherMotion = this.prefs.weatherEffects && !this.prefs.reducedMotion;
    const flash = weatherMotion && weather === 'heavyRain' ? stormFlash(tick) : 0;
    const weatherDef = this.weatherBlend;
    weatherDef.update(weather, dt, this.effectTime, weatherMotion);
    this.lighting.update(time, weather, flash * weatherDef.rainIntensity, weatherDef);
    const palette = seasonPalette(this.season, this.country);
    (this.scene.background as THREE.Color).set(0x151b24).lerp(this.weatherColor.set(palette.sky), time.daylight);
    // Continuous tint avoids a visible color jump as either body crosses the horizon.
    this.fieldMaterial.color.set(this.fieldMaterial.map ? 0xffffff : seasonGroundColor(this.season, this.country));
    this.fieldMaterial.color.lerp(this.weatherColor.set(this.fieldMaterial.map ? 0xd2ddeb : 0x404b47), darkness);

    this.weatherFog.color.set(0x242932).lerp(this.weatherColor.set(0x899086), time.daylight);
    const wet = weatherDef.rainIntensity;
    this.soilMaterial.color.setScalar(1 - wet * .36);
    this.soilMaterial.roughness = 1 - wet * .46;
    if (this.vehicleTracksView) this.vehicleTracksView.material.opacity = (this.season === 'winter' ? .49 : .34) * (1 - .52 * wet);
    this.weatherFog.density = .0015 + weatherDef.fogIntensity * .018;
    this.fieldMaterial.roughness = .98 - weatherDef.rainIntensity * .48;
    if (this.wetRoads) {
      this.wetRoads.visible = weatherDef.rainIntensity > .1 && this.prefs.weatherEffects;
      (this.wetRoads.material as THREE.MeshStandardMaterial).opacity = weatherDef.rainIntensity * .52;
      this.puddleRain.set(this.effectTime, this.prefs.reducedMotion || !this.prefs.particles ? 0 : 1);
    }
    this.scene.fog = this.prefs.weatherEffects ? this.weatherFog : null;
    this.cloudDrift.set(-weatherDef.drift, weatherMotion ? (.2 + .08 * weatherDef.rainIntensity) * time.daylight * (1 - weatherDef.fogIntensity) : 0);
    this.groundLights.mist.value = this.prefs.weatherEffects ? (time.dawnMist * .07 + weatherDef.fogIntensity * .045) * (1 - weatherDef.rainIntensity) : 0;
    if (this.headlightBeamMaterial) {
      this.headlightBeamMaterial.opacity = (.24 + .28 * darkness) * (1 - .34 * weatherDef.fogIntensity);
    }
    const budget = this.prefs.graphics === 'auto' ? this.resolution.scale : this.prefs.graphics === 'low' ? .5 : 1;
    this.precipitation?.update(this.effectTime, weatherMotion ? weatherDef.rainIntensity : 0,
      weatherMotion ? weatherDef.snowIntensity ?? 0 : 0, budget);
    const lively = weatherMotion && this.prefs.graphics !== 'low';
    this.breeze.set(this.effectTime, lively && !night ? weatherDef.gust : 0);
    this.scatter.z = lively ? Math.max(0, this.scatter.z - dt * .42) : 0;
    const detail = lively && this.prefs.particles ? budget * Math.min(1, .55 + .25 * this.camera.zoom) : 0;
    this.ambientLife?.update(this.effectTime, weatherDef, time, detail);
    if (weatherMotion) this.water.x += dt * weatherDef.riverFlowMult;
    this.water.y = time.daylight;
    this.water.z = time.twilight;
    this.water.w = budget * (1 - .5 * weatherDef.fogIntensity);
    this.effectTime += dt;
  }

  handleEvents(state: SimState, events: readonly SimEvent[]): void {
    this.terrain = state.terrain;
    if (events.some((event) => event.type === 'fenceDemolished')) this.rebuildFences(state);
    let structuresChanged = false;
    const buildingsChanged = new Set<number>();
    const earthBlasts = new Set(events.filter((event) => event.type === 'groundImpact').map((event) => `${Math.round(event.impact.pos.x)}:${Math.round(event.impact.pos.y)}`));
    const durableBlasts = new Set([...earthBlasts, ...events.filter((event) => event.type === 'artilleryImpact' || event.type === 'mineTriggered' || event.type === 'buildingDestroyed').map((event) => `${Math.round(event.pos.x)}:${Math.round(event.pos.y)}`)]);
    for (const event of events) {
      if (event.type === 'buildingDestroyed' || (event.type === 'unitDied' &&
        (event.role === 'vehicle' || event.role === 'troop_transport' || event.role === 'gun_truck' || event.role === 'jeep_transport'))) {
        this.aftermath.start(...this.groundWorld(event.pos.x, event.pos.y), event.type === 'buildingDestroyed' ? 78 : 36);
      }
      if (event.type === 'treeHit') {
        this.treeSplinters(event, state.seed);
      } else if (event.type === 'groundImpact') {
        this.blast(event.impact.pos, event.blastRadius, event.impact.kind === 'mortar' ? 0xc1a06a : 0xe2a04c);
        this.earthDust(event.impact, state.seed);
      } else if (event.type === 'shot') {
        const targetRoot = event.targetId === null ? undefined : this.unitViews.get(event.targetId);
        const body = targetRoot?.children.find((child) => child.userData.aimTarget);
        this.pendingTracers.push({ ...event, lastTargetHeight: body?.getWorldPosition(new THREE.Vector3()).y });
      } else if (event.type === 'grenadeThrown') {
        this.grenadeArc(event.from, event.to);
      } else if (event.type === 'enemySmokeAssaultDeployed') {
        const thrower = state.units.find((unit) => unit.id === event.unitId);
        if (thrower) this.grenadeArc(thrower.pos, event.pos);
      } else if (event.type === 'tankCrewBailedOut') {
        this.pulse(event.pos, 0xd9aa62, .6);
      } else if (event.type === 'artilleryOrdered' || event.type === 'airSupportOrdered' || event.type === 'mortarFired' || event.type === 'flareOrdered') {
        this.pulse(event.pos, 0xc68a49, .32);
      } else if (event.type === 'explosion') {
        const key = `${Math.round(event.pos.x)}:${Math.round(event.pos.y)}`;
        if (!durableBlasts.has(key)) this.blast(event.pos, event.radius, 0xd98242);
      } else if (event.type === 'artilleryImpact' || event.type === 'mineTriggered' || event.type === 'satchelDetonated' || event.type === 'enemyChargeDetonated' || event.type === 'buildingDestroyed') {
        const radius = 'radius' in event ? event.radius : 44;
        if (!earthBlasts.has(`${Math.round(event.pos.x)}:${Math.round(event.pos.y)}`)) this.blast(event.pos, radius, 0xe2a04c);
      } else if (event.type === 'healed') this.pulse(event.pos, 0x8fc57b, .7);
      else if (event.type === 'moveOrdered') this.pulse(event.pos, COLORS.marker, .48);
      else if (event.type === 'breakthrough') this.pulse(event.pos, COLORS.danger, .85);
      else if (event.type === 'unitDied') this.pulse(event.pos, event.team === 'friendly' ? 0x7292a9 : 0xa75a45, .8);
      if (event.type === 'structureDemolished' || event.type === 'wireConstructionStarted' || event.type === 'wireBreached' || event.type === 'sandbagPlaced' || event.type === 'trenchBuilt' || event.type === 'mineLaid' || event.type === 'constructionCompleted' || event.type === 'constructionAbandoned' || event.type === 'mineTriggered') structuresChanged = true;
      if (event.type === 'buildingHit' || event.type === 'buildingDestroyed') buildingsChanged.add(event.buildingId);
    }
    if (structuresChanged) { this.clearGroup(this.structureGroup, true); this.structures(state); }
    for (const id of buildingsChanged) {
      const building = state.buildings.find((candidate) => candidate.id === id);
      if (!building) continue;
      const previous = this.buildingViews.get(id);
      if (previous?.userData.damageStage === buildingDamageStage(building)) continue;
      if (previous) { this.buildingsGroup.remove(previous); this.clearGroup(previous, true); }
      if (buildingDamageStage(building) === 4 && previous) {
        const { x, y, z } = previous.position;
        this.aftermath.start(x, y + buildingArchitecture(building).floors * FLOOR_HEIGHT * WORLD_UNITS_PER_PIXEL, z, 48);
      }
      this.ambientLife?.stopChimney(id);
      this.building(building, state.seed);
    }
  }

  private pulse(pos: Vec2, color: number, lifetime: number): void {
    const [x, , z] = this.groundWorld(pos.x, pos.y);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.08, .13, 32, 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false }));
    ring.geometry.rotateX(-Math.PI / 2);
    ring.name = 'terrain-pulse'; ring.position.set(x, 0, z);
    ring.userData.groundRingCenter = { ...pos }; ring.userData.groundRingOffset = .055;
    this.updateGroundRing(ring, 1);
    ring.userData.ttl = lifetime; ring.userData.max = lifetime; this.effectGroup.add(ring);
  }

  private tracer(muzzle: THREE.Vector3, target: THREE.Vector3, team: 'friendly' | 'enemy', shooterId: number): void {
    // A newly aimed shot replaces this gun's previous trail, so two different
    // firing directions cannot linger beside a single visible barrel.
    for (const previous of [...this.effectGroup.children]) {
      if (previous.userData.tracerShooterId !== shooterId) continue;
      this.effectGroup.remove(previous);
      const line = previous as THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
      line.geometry.dispose(); line.material.dispose();
    }
    const [a, b] = tracerWorldEndpoints(muzzle, target);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: team === 'friendly' ? 0xffdf8e : 0xff8557, transparent: true, opacity: .86 }));
    line.userData.ttl = TRACER_LIFETIME; line.userData.max = TRACER_LIFETIME; this.effectGroup.add(line);
    line.userData.tracerShooterId = shooterId;
  }

  private flushTracers(): void {
    if (this.pendingTracers.length === 0) return;
    const pending = this.pendingTracers.splice(0);
    for (const event of pending) {
      const shooterRoot = this.unitViews.get(event.shooterId);
      const target = this.shotTargetWorld(event);
      const secondary = shooterRoot !== undefined && this.isTankMachineGunShot(shooterRoot, event);
      // The event's shot, rather than a newly acquired target, owns this muzzle.
      if (shooterRoot) this.aimWeaponAt(shooterRoot, target, secondary);
      const weapon = (secondary ? shooterRoot?.getObjectByName('tank-machine-gun') : shooterRoot?.getObjectByName('vehicle-weapon') ?? shooterRoot?.getObjectByName('infantry-weapon')) as THREE.Mesh | undefined;
      let muzzle: THREE.Vector3;
      if (weapon !== undefined) {
        muzzle = weaponMuzzleWorldPosition(weapon, weapon.userData.weaponLength as number);
      } else {
        const [x, y, z] = this.groundWorld(event.from.x, event.from.y, .4);
        muzzle = new THREE.Vector3(x, y, z);
      }

      if (weapon && shooterRoot) {
        this.firingAims.set(event.shooterId, {
          direction: target.clone().sub(muzzle).normalize(),
          bodyFacing: -shooterRoot.rotation.y - Math.PI / 2,
          expiresAt: this.effectTime + TRACER_LIFETIME,
          secondary,
        });
      }
      if (event.weapon === getContent().weapons.flamethrower?.name) this.flameStream(muzzle, target);
      else if (event.weapon === getContent().weapons.rifle_grenade?.name) this.grenadeArc(event.from, event.to);
      else this.tracer(muzzle, target, event.shooterTeam, event.shooterId);
      const flash = new THREE.Mesh(this.cachedGeometry('muzzle-flash', () => new THREE.OctahedronGeometry(.085)), new THREE.MeshBasicMaterial({ color: 0xffecad, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      flash.position.copy(muzzle); flash.userData.muzzleFlash = true; flash.userData.shooterId = event.shooterId; flash.userData.ttl = .07; flash.userData.max = .07;
      this.effectGroup.add(flash);
    }
  }

  private flameStream(muzzle: THREE.Vector3, target: THREE.Vector3): void {
    const direction = target.clone().sub(muzzle), length = direction.length();
    if (length < .01) return;
    for (const [radius, color] of [[.23, 0xff650c], [.11, 0xffdf68]]) {
      const stream = new THREE.Mesh(this.cachedGeometry(`flame-stream:${radius}`, () => new THREE.CylinderGeometry(radius!, .025, 1, 8)),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      stream.name = 'flame-stream'; stream.position.copy(muzzle).addScaledVector(direction, .5);
      stream.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
      stream.scale.y = length; stream.userData.fixedEffectScale = true;
      stream.userData.ttl = .45; stream.userData.max = .45; this.effectGroup.add(stream);
    }
  }

  private grenadeArc(from: Vec2, to: Vec2): void {
    const points: THREE.Vector3[] = [];
    const [ax, ay, az] = this.groundWorld(from.x, from.y);
    const [bx, by, bz] = this.groundWorld(to.x, to.y);
    for (let i = 0; i <= 12; i++) { const t = i / 12; points.push(new THREE.Vector3(THREE.MathUtils.lerp(ax, bx, t), Math.max(THREE.MathUtils.lerp(ay, by, t), this.groundHeight(THREE.MathUtils.lerp(from.x, to.x, t), THREE.MathUtils.lerp(from.y, to.y, t))) + .12 + Math.sin(t * Math.PI) * .7, THREE.MathUtils.lerp(az, bz, t))); }
    const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xe2c27e, transparent: true, opacity: .72 }));
    arc.userData.ttl = .65; arc.userData.max = .65; this.effectGroup.add(arc);
  }

  private blast(pos: Vec2, radius: number, color: number): void {
    if (!this.prefs.particles) return;
    const [x, y, z] = this.groundWorld(pos.x, pos.y);
    const outer = Math.max(.2, radius * WORLD_UNITS_PER_PIXEL);
    if (!this.prefs.reducedMotion) {
      this.blastClouds?.start(x, y, z, outer);
      this.groundLights.flash(x, z, outer * 2 + .65);
      this.foliageWind.blast.set(x, z, outer + .7, 1);
      const phase = this.breeze.x * .16;
      const dx = 14 * Math.sin(phase) + 1 - x, dz = 9 * Math.cos(phase) - z;
      if (this.breeze.y && this.scatter.z <= 0 && Math.hypot(dx, dz) < outer + 5) this.scatter.set(dx, dz, 1);
    }
    // Feather a hot core into a thin dust front instead of an opaque disc.
    const geometry = new THREE.RingGeometry(.01, outer, 40, 8);
    geometry.rotateX(-Math.PI / 2);
    const points = geometry.getAttribute('position');
    const colors = new THREE.BufferAttribute(new Float32Array(points.count * 4), 4);
    const earth = new THREE.Color(color), hot = new THREE.Color(0xffefb3), tint = new THREE.Color();
    for (let i = 0; i < points.count; i++) {
      const r = Math.hypot(points.getX(i), points.getZ(i)) / outer;
      const core = Math.max(0, 1 - r * 2);
      const front = Math.max(0, 1 - Math.abs(r - .8) * 5);
      tint.copy(earth).lerp(hot, core);
      colors.setXYZW(i, tint.r, tint.g, tint.b, core * .72 + front * .48);
    }
    geometry.setAttribute('color', colors);
    const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    ring.name = 'terrain-blast'; ring.position.set(x, 0, z);
    ring.userData.groundRingCenter = { ...pos }; ring.userData.groundRingOffset = .04;
    this.updateGroundRing(ring, 1);
    ring.userData.ttl = .75; ring.userData.max = .75; this.effectGroup.add(ring);
    if (this.prefs.reducedMotion) return;
    const flash = new THREE.Mesh(this.cachedGeometry('soft-puff', puffGeometry), new THREE.MeshBasicMaterial({
      vertexColors: true, color: 0xffc469, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    }));
    flash.name = 'blast-flash'; flash.position.set(x, y + .3, z); flash.scale.setScalar(outer * .8);
    flash.userData.fixedEffectScale = true; flash.userData.ttl = flash.userData.max = .2;
    this.effectGroup.add(flash);
  }

  private updateGroundRing(ring: THREE.Mesh, scale: number): void {
    const center = ring.userData.groundRingCenter as Vec2;
    const positions = ring.geometry.getAttribute('position');
    ring.scale.set(scale, 1, scale);
    for (let i = 0; i < positions.count; i++) {
      positions.setY(i, this.groundHeight(center.x + positions.getX(i) * scale / WORLD_UNITS_PER_PIXEL,
        center.y + positions.getZ(i) * scale / WORLD_UNITS_PER_PIXEL) + (ring.userData.groundRingOffset as number));
    }
    positions.needsUpdate = true;
    ring.geometry.computeBoundingSphere();
  }

  private updateTacticalVisibility(state: SimState, selection: readonly number[]): void {
    const selectedIds = new Set(selection);
    const soldiers = state.units.filter((unit) => selectedIds.has(unit.id) && !unit.dead && unit.health > 0 && !unit.crossed).slice(0, MAX_SQUAD_CAP);
    this.tacticalCount.value = this.prefs.fadeObstructions ? soldiers.length : 0;
    soldiers.forEach((unit, index) => this.tacticalPoints[index]!.set(...this.groundWorld(unit.pos.x, unit.pos.y)));
    for (const building of state.buildings) {
      const root = this.buildingViews.get(building.id);
      if (!root || building.destroyed) continue;
      const fade = this.prefs.fadeObstructions && soldiers.some((unit) =>
        unit.pos.x >= building.pos.x - 18 && unit.pos.x <= building.pos.x + building.cols * state.terrain.cell + 18
        && unit.pos.y >= building.pos.y - 24 && unit.pos.y <= building.pos.y + building.rows * state.terrain.cell + 8);
      if (this.buildingFade.get(root) === fade) continue;
      this.buildingFade.set(root, fade);
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const original = (object.userData.unfadedMaterial ?? object.material) as THREE.Material;
        object.userData.unfadedMaterial = original;
        if (!fade) { object.material = original; return; }
        let material = this.fadedMaterials.get(original);
        if (!material) { material = original.clone(); material.transparent = true; material.opacity = .2; material.depthWrite = false; this.fadedMaterials.set(original, material); this.sharedMaterials.push(material); }
        object.material = material;
      });
    }
  }

  /** Always deform from the original pose so overlapping marks and reloads agree. */
  private wearPropInstances(marks: readonly GroundImpact[]): void {
    const hits = marks.map(mark => {
      const [x, , z] = simulationToWorld(mark.pos.x, mark.pos.y, 0, this.fieldBounds);
      return { x, z, radius: GROUND_IMPACT_LOOK[mark.kind].radius * WORLD_UNITS_PER_PIXEL * 1.45 };
    });
    const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), color = new THREE.Color();
    for (const object of this.propsGroup.children) {
      if (!(object instanceof THREE.InstancedMesh)) continue;
      const low = object.userData.vegetationKind === TERRAIN_KIND.shrub || object.userData.vegetationKind === TERRAIN_KIND.tallGrass;
      if (!low && (!object.userData.fenceProp || object.name === 'fence-debris')) continue;
      let original = this.unworn.get(object);
      if (!original && !marks.length) continue;
      if (!original) {
        original = new Float32Array(object.instanceMatrix.array);
        this.unworn.set(object, original);
      }
      const newlyColored = !object.instanceColor;
      for (let index = 0; index < object.count; index++) {
        matrix.fromArray(original, index * 16); position.setFromMatrixPosition(matrix);
        let wear = 0;
        for (const hit of hits) {
          const dx = hit.x - position.x, dz = hit.z - position.z;
          wear = Math.max(wear, 1 - (dx * dx + dz * dz) / (hit.radius * hit.radius));
        }
        if (wear > 0) {
          if (low) matrix.scale(new THREE.Vector3(1 + .18 * wear, 1 - .87 * wear, 1 + .18 * wear));
          else {
            // Sag rails and tilt posts without opening false gaps in cover.
            matrix.elements[13] -= wear * .055;
            matrix.multiply(new THREE.Matrix4().makeRotationX((index % 2 ? 1 : -1) * wear * .28));
          }
        }
        object.setMatrixAt(index, matrix);
        object.setColorAt(index, color.setRGB(1 - .57 * wear, 1 - .79 * wear, 1 - .84 * wear));
      }
      object.instanceMatrix.needsUpdate = true;
      if (object.instanceColor) object.instanceColor.needsUpdate = true;
      if (newlyColored) (object.material as THREE.Material).needsUpdate = true;
    }
  }

  private updateGroundImpacts(state: SimState): void {
    const history = state.groundImpacts ?? [];
    if (this.wearIds?.length === history.length && history.every((mark, i) => this.wearIds![i] === mark.id)) return;
    this.wearIds = history.map(mark => mark.id);
    this.wearPropInstances(history);
    const onLand = (px: number, py: number) => {
      if (!insideField(px, py, this.fieldBounds)) return false;
      const terrain = state.terrain, index = Math.floor(py / terrain.cell) * terrain.cols + Math.floor(px / terrain.cell);
      return terrain.kinds?.[index] !== TERRAIN_KIND.river && (!this.terrainZones || !isRiverAt(this.terrainZones, state.seed, px, py)) && !terrain.bridges?.some((bridge) => bridgeContains(bridge, { x: px, y: py }));
    };
    const split = Math.max(0, history.length - DETAILED_IMPACTS);
    if (split && !this.oldScars) {
      // Flat shading derives the normal from the draped triangles. Use the
      // scene lights so settled soil follows weather and the day/night cycle.
      const soil = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true,
        roughness: 1, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      soil.forceSinglePass = true;
      this.oldScars = new THREE.Mesh(new ScarGeometry(), soil);
      this.oldScars.name = 'settled-craters';
      this.oldScars.renderOrder = -2;
      this.oldScars.receiveShadow = true;
      this.oldScars.frustumCulled = false;
      this.groundImpactGroup.add(this.oldScars);
    }
    if (this.oldScars) {
      this.oldScars.visible = split > 0;
      this.oldScars.geometry.sync(history.slice(0, split), state.seed, (x, y) => this.groundHeight(x, y), onLand, this.fieldBounds);
    }
    const marks = history.slice(split), live = new Set(marks.map((mark) => mark.id));
    for (const [id, view] of this.groundImpactViews) if (!live.has(id)) {
      this.clearGroup(view, true, false); this.groundImpactGroup.remove(view); this.groundImpactViews.delete(id);
    }
    for (const mark of marks) {
      if (this.groundImpactViews.has(mark.id)) continue;
      const [x, y, z] = this.groundWorld(mark.pos.x, mark.pos.y);
      const land = (dx: number, dz: number) => onLand(mark.pos.x + dx / WORLD_UNITS_PER_PIXEL, mark.pos.y + dz / WORLD_UNITS_PER_PIXEL);
      const geometry = groundImpactGeometry(mark.kind, state.seed ^ mark.id,
        (dx, dz) => this.groundHeight(mark.pos.x + dx / WORLD_UNITS_PER_PIXEL, mark.pos.y + dz / WORLD_UNITS_PER_PIXEL) - y, land);
      const mesh = new THREE.Mesh(geometry, this.soilMaterial);
      mesh.name = `ground-impact-${mark.kind}`; mesh.userData.impactId = mark.id;
      mesh.position.set(x, y + (mark.id % 1024) * .00001, z); mesh.castShadow = true; mesh.receiveShadow = true;
      const root = new THREE.Group(); root.name = 'persistent-ground-damage';
      const scorchMaterial = this.cachedWearMaterial();
      const scorch = new THREE.Mesh(scorchGeometry(GROUND_IMPACT_LOOK[mark.kind].radius, state.seed ^ mark.id,
        (dx, dz) => this.groundHeight(mark.pos.x + dx / WORLD_UNITS_PER_PIXEL, mark.pos.y + dz / WORLD_UNITS_PER_PIXEL) - y, land), scorchMaterial);
      scorch.renderOrder = -1; scorch.position.copy(mesh.position); root.add(scorch, mesh);
      this.groundImpactGroup.add(root); this.groundImpactViews.set(mark.id, root);
    }
  }

  private cachedWearMaterial(): THREE.MeshBasicMaterial {
    const key = 'scorch-alpha';
    const existing = this.basicMaterialCache.get(key);
    if (existing) return existing;
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.basicMaterialCache.set(key, material); this.sharedMaterials.push(material); return material;
  }

  private updateVehicleTracks(state: SimState): void {
    const tracks = state.vehicleTracks ?? [];
    const key = `${tracks.length}:${tracks.reduce((latest, track) => Math.max(latest, track.tick), -1)}`;
    if (this.vehicleTracksKey === key) return;
    this.vehicleTracksKey = key;
    if (!tracks.length) {
      if (this.vehicleTracksView) { this.groundImpactGroup.remove(this.vehicleTracksView); this.vehicleTracksView.geometry.dispose(); this.vehicleTracksView.material.dispose(); this.vehicleTracksView = null; }
      return;
    }
    if (!this.vehicleTracksView) {
      const winter = this.season === 'winter';
      const treads = new THREE.MeshBasicMaterial({ color: winter ? 0x4a6177 : 0x382d21, opacity: winter ? .49 : .34,
        transparent: true, depthWrite: false, side: THREE.DoubleSide });
      this.vehicleTracksView = new THREE.Mesh(new VehicleTrackGeometry(), treads);
      this.vehicleTracksView.frustumCulled = false;
      this.vehicleTracksView.name = 'persistent-vehicle-tracks'; (this.vehicleTracksView.material as THREE.Material).side = THREE.DoubleSide;
      this.groundImpactGroup.add(this.vehicleTracksView);
    }
    this.vehicleTracksView.geometry.sync(tracks, (x, y) => this.groundWorld(x, y));
  }

  private updateDamagedTrees(state: SimState): void {
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const tree of state.treeDamage ?? []) {
      const stage = tree.cleared ? 4 : treeDamageStage(tree.health), old = this.damagedTreeViews.get(tree.cell);
      if (old?.stage === stage) continue;
      if (tree.cleared && old) {
        old.mesh.visible = false;
        old.stage = stage;
        continue;
      }
      if (old) { this.damagedTreeGroup.remove(old.mesh); old.mesh.geometry.dispose(); }
      for (const { mesh, index } of this.treeInstances.get(tree.cell) ?? []) {
        mesh.setMatrixAt(index, hidden); mesh.instanceMatrix.needsUpdate = true;
      }
      const pos = treeCellPosition(state.terrain, tree.cell), col = tree.cell % state.terrain.cols, row = Math.floor(tree.cell / state.terrain.cols);
      const variation = ((col * 73856093) ^ (row * 19349663) ^ state.seed) >>> 0;
      const mesh = new THREE.Mesh(damagedTreeGeometry(tree, this.season, state.seed), this.fortificationMaterial);
      const [x, , z] = this.groundWorld(pos.x, pos.y); this.placeOnGround(mesh, x, .025, z);
      mesh.rotation.y = (variation % 360) * Math.PI / 180; mesh.scale.setScalar(.86 + (variation % 23) * .01);
      mesh.visible = !tree.cleared;
      mesh.name = 'damaged-tree'; mesh.userData.treeCell = tree.cell; mesh.userData.damageStage = stage;
      mesh.castShadow = true; mesh.receiveShadow = true; this.damagedTreeGroup.add(mesh); this.damagedTreeViews.set(tree.cell, { stage, mesh });
    }
  }

  private treeSplinters(event: Extract<SimEvent, { type: 'treeHit' }>, seed: number): void {
    const count = event.blast ? 14 : 6, rng = deriveRng(seed ^ event.cell, Math.round(event.health * 100)), lifetime = event.blast ? .95 : .55;
    const chips = new THREE.InstancedMesh(this.cachedGeometry('wood-splinter', () => new THREE.IcosahedronGeometry(1, 0)),
      new THREE.MeshBasicMaterial({ color: 0xc7a374, transparent: true, opacity: 1, depthWrite: false }), count);
    const velocities = new Float32Array(count * 3), sizes = new Float32Array(count), matrix = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = rngRange(rng, 0, Math.PI * 2), speed = rngRange(rng, .4, event.blast ? 2.2 : 1.1);
      velocities.set([Math.cos(angle) * speed, rngRange(rng, .5, 1.8), Math.sin(angle) * speed], i * 3);
      sizes[i] = rngRange(rng, .035, event.blast ? .085 : .055); matrix.scale.set(sizes[i]! * .3, sizes[i]! * 1.6, sizes[i]! * .3); matrix.updateMatrix(); chips.setMatrixAt(i, matrix.matrix);
    }
    chips.name = 'tree-splinters'; chips.userData.woodSplinters = true; chips.userData.velocities = velocities; chips.userData.sizes = sizes;
    chips.userData.ttl = lifetime; chips.userData.max = lifetime;
    const [x, , z] = this.groundWorld(event.pos.x, event.pos.y); this.placeOnGround(chips, x, .4, z); this.effectGroup.add(chips);
  }

  private earthDust(mark: GroundImpact, seed: number): void {
    if (!this.prefs.particles || this.prefs.reducedMotion) return;
    const look = GROUND_IMPACT_LOOK[mark.kind], rng = deriveRng(seed, mark.id), radius = look.radius * WORLD_UNITS_PER_PIXEL;
    const dust = new THREE.InstancedMesh(this.cachedGeometry('earth-dust-clod', () => new THREE.IcosahedronGeometry(1, 0)),
      new THREE.MeshBasicMaterial({ color: look.color, transparent: true, opacity: .6, depthWrite: false }), look.dust);
    dust.name = `earth-dust-${mark.kind}`;
    const velocities = new Float32Array(look.dust * 3), sizes = new Float32Array(look.dust);
    const matrix = new THREE.Object3D();
    for (let i = 0; i < look.dust; i++) {
      const angle = rngRange(rng, 0, Math.PI * 2), speed = rngRange(rng, .7, 1.6) * radius;
      velocities.set([Math.cos(angle) * speed, rngRange(rng, 1.1, 2) * radius + .3, Math.sin(angle) * speed], i * 3);
      sizes[i] = radius * rngRange(rng, .09, .20); matrix.scale.setScalar(sizes[i]!); matrix.updateMatrix(); dust.setMatrixAt(i, matrix.matrix);
    }
    dust.userData.earthDust = true; dust.userData.velocities = velocities; dust.userData.sizes = sizes;
    dust.userData.ttl = look.seconds; dust.userData.max = look.seconds;
    const [x, , z] = this.groundWorld(mark.pos.x, mark.pos.y); this.placeOnGround(dust, x, .04, z); this.effectGroup.add(dust);
  }

  private retainedFx(key: string, signature: string, create: (group: THREE.Group) => void): THREE.Group {
    this.retainedFxLive.add(key);
    const previous = this.retainedFxViews.get(key);
    if (previous?.signature === signature) return previous.group;
    if (previous) {
      this.retainedFxGroup.remove(previous.group);
      this.clearGroup(previous.group, true, false);
    }
    const group = new THREE.Group();
    create(group);
    this.retainedFxGroup.add(group);
    this.retainedFxViews.set(key, { signature, group });
    return group;
  }

  private updateStateFx(state: SimState): void {
    if (state.ticks === this.stateFxTick) return;
    this.stateFxTick = state.ticks;
    this.retainedFxLive.clear();
    // State markers are rebuilt as simulation time advances. Their shapes are
    // shared and cached below, so keep cached geometry alive between updates.
    this.clearGroup(this.stateFxGroup, true, false);
    for (const charge of [...state.satchelCharges.map((charge) => ({ ...charge, enemy: false })),
      ...state.enemyDemolitionCharges.map((charge) => ({ ...charge, enemy: true }))]) {
      const def = charge.enemy ? CONFIG.enemySappers : CONFIG.satchel;
      const name = charge.enemy ? 'enemy-demolition' : 'satchel';
      const [x, , z] = this.groundWorld(charge.pos.x, charge.pos.y);
      const bag = new THREE.Group(); bag.name = `${name}-charge`; bag.userData.chargeId = charge.id;
      const body = new THREE.Mesh(this.cachedGeometry('satchel-bag', () => new THREE.BoxGeometry(.38, .17, .27)), this.material(charge.enemy ? 0x985849 : 0x777052));
      bag.add(body);
      for (const offset of [-.11, .11]) {
        const strap = new THREE.Mesh(this.cachedGeometry('satchel-strap', () => new THREE.BoxGeometry(.035, .19, .29)), this.material(0x423d31));
        strap.position.x = offset; bag.add(strap);
      }
      const fuse = new THREE.Mesh(this.cachedGeometry('satchel-fuse', () => new THREE.SphereGeometry(.045, 6, 4)), this.basicMaterial(0xff6947));
      fuse.position.y = .14; bag.add(fuse);
      this.placeOnGround(bag, x, .12, z); this.stateFxGroup.add(bag);
      const radius = def.radius * WORLD_UNITS_PER_PIXEL;
      const danger = new THREE.Mesh(drapedRingGeometry(state.terrain, charge.pos, radius - .025, radius), this.material(0xd65c43, .65, true));
      danger.name = `${name}-blast-radius`; danger.userData.chargeId = charge.id; this.stateFxGroup.add(danger);
      const fraction = charge.ticksRemaining / (def.fuseSeconds * CONFIG.tickRate);
      const countdown = new THREE.Mesh(drapedRingGeometry(state.terrain, charge.pos, .26, .31, .055, Math.PI * 2 * fraction), this.material(0xffbc65, .95, true));
      countdown.name = `${name}-fuse-countdown`; countdown.userData.ticksRemaining = charge.ticksRemaining;
      this.stateFxGroup.add(countdown);
    }
    for (const plan of state.enemySmokeAssaults ?? []) if (!plan.deployed) {
      const radius = CONFIG.smoke.radius * WORLD_UNITS_PER_PIXEL;
      const ring = new THREE.Mesh(drapedRingGeometry(state.terrain, plan.pos, radius - .035, radius, .055),
        this.material(0xd9b36a, .8, true));
      ring.name = 'enemy-smoke-warning'; ring.userData.assaultId = plan.id;
      this.stateFxGroup.add(ring);
      const thrower = state.units.find((unit) => unit.id === plan.leaderId && !unit.dead && unit.health > 0);
      if (thrower) {
        const marker = new THREE.Mesh(this.cachedGeometry('enemy-smoke-thrower', () => new THREE.ConeGeometry(.09, .18, 4)), this.material(0xe5bf72));
        marker.name = 'enemy-smoke-thrower'; marker.userData.unitId = thrower.id; marker.rotation.z = Math.PI;
        const [tx, , tz] = this.groundWorld(thrower.pos.x, thrower.pos.y); this.placeOnGround(marker, tx, .95, tz); this.stateFxGroup.add(marker);
      }
    }
    for (const cloud of state.smokes) {
      const container = this.retainedFx(`smoke:${cloud.id}`, `${cloud.pos.x}:${cloud.pos.y}:${cloud.radius}`, (group) => {
        const material = this.basicMaterial(0xc9c8bd, .49);
        material.vertexColors = true;
        material.side = THREE.FrontSide;
        const smoke = new SmokeCloud(this.cachedGeometry('soft-puff', puffGeometry), material,
          Math.max(.35, cloud.radius * WORLD_UNITS_PER_PIXEL), cloud.id);
        smoke.position.set(...this.groundWorld(cloud.pos.x, cloud.pos.y, .25));
        group.add(smoke);
      });
      // Gameplay smoke remains visible even with cosmetic particles disabled.
      (container.children[0] as SmokeCloud).animate(this.prefs.reducedMotion || !this.prefs.particles ? 0 : this.effectTime);
    }
    for (const fire of state.campfires) {
      const group = this.retainedFx(`fire:${fire.id}`, `${fire.pos.x}:${fire.pos.y}:${fire.radius}`, (group) => {
        const [x, , z] = this.groundWorld(fire.pos.x, fire.pos.y);
        group.userData.campfireId = fire.id;
        this.placeOnGround(group, x, .04, z);
        for (const angle of [-.55, .55]) {
          const log = new THREE.Mesh(this.cachedGeometry('campfire-log', () => new THREE.CylinderGeometry(.045, .055, .55, 6)), this.material(0x483024));
          log.rotation.z = Math.PI / 2; log.rotation.y = angle; log.position.y = .06;
          group.add(log);
        }
        const flame = new THREE.Mesh(this.cachedGeometry('campfire-flame', () => new THREE.ConeGeometry(.19, .55, 7)), this.basicMaterial(0xf87820, .85));
        flame.position.y = .3; group.add(flame);
        const core = new THREE.Mesh(this.cachedGeometry('campfire-core', () => new THREE.ConeGeometry(.1, .34, 6)), this.basicMaterial(0xffdf7b));
        core.position.y = .23; group.add(core);
        const light = new THREE.PointLight(0xffa34b, 4, fire.radius * WORLD_UNITS_PER_PIXEL * 2, 2);
        light.position.y = .55; group.add(light);
      });
      const flicker = this.prefs.reducedMotion ? 1 : .9 + .1 * Math.sin(state.ticks * .8 + fire.id);
      group.children[2]!.scale.y = flicker;
      group.children[3]!.scale.y = flicker;
      (group.children[4] as THREE.PointLight).intensity = 4 * flicker;
    }
    for (const flare of state.flares) {
      const pending = (flare.pendingTicksRemaining ?? 0) > 0;
      this.retainedFx(`flare:${flare.id}`, `${flare.pos.x}:${flare.pos.y}:${flare.radius}:${pending}`, (group) => {
        const [x, , z] = this.groundWorld(flare.pos.x, flare.pos.y);
        const glowRadius = pending ? .11 : .19;
        const glow = new THREE.Mesh(this.cachedGeometry(`flare:${glowRadius}`, () => new THREE.SphereGeometry(glowRadius, 9, 6)), pending ? this.material(0xd9b77c, .4) : this.basicMaterial(0xffedba));
        this.placeOnGround(glow, x, pending ? 1.4 : 4.2, z); group.add(glow);
        if (!pending) { const light = new THREE.PointLight(0xffcf79, 9, flare.radius * WORLD_UNITS_PER_PIXEL * 2.5, 2); light.position.copy(glow.position); group.add(light); }
      });
    }
    for (const strike of state.strikes) {
      if (!strikeIsImminent(strike, state.ticks)) continue;
      this.retainedFx(`strike:${strike.id}`, `${strike.pos.x}:${strike.pos.y}:${strike.radius}:${strike.source}`, (group) => {
        const [x, , z] = this.groundWorld(strike.pos.x, strike.pos.y);
        const color = strike.source === 'enemy' ? 0xd1503f : 0xe2bd65;
        const outerRadius = strike.radius * WORLD_UNITS_PER_PIXEL;
        const innerRadius = Math.max(.2, outerRadius - .06);
        const ring = new THREE.Mesh(drapedRingGeometry(this.terrain, strike.pos, innerRadius, outerRadius), this.basicMaterial(color, .62));
        ring.userData.strikeId = strike.id;
        group.add(ring);
        const dot = new THREE.Mesh(this.cachedGeometry('strike-dot', () => new THREE.SphereGeometry(.08, 6, 4)), this.basicMaterial(color)); this.placeOnGround(dot, x, .11, z); group.add(dot);
      });
    }
    for (const projectile of state.projectiles) {
      const [x, , z] = this.groundWorld(projectile.pos.x, projectile.pos.y);
      const group = this.retainedFx(`projectile:${projectile.id}`, `${projectile.arc}:${projectile.team}`, (group) => {
        const radius = projectile.arc ? .09 : .045;
        const shell = new THREE.Mesh(this.cachedGeometry(`projectile:${radius}`, () => new THREE.SphereGeometry(radius, 6, 4)), this.material(projectile.team === 'friendly' ? 0xffdfa0 : 0xe28b5c, .5));
        group.add(shell);
      });
      this.placeOnGround(group, x, projectile.arc ? .75 : .25, z);
    }
    for (const site of state.constructionSites) {
      const marker = this.structureGroup.children.find((child) => child.userData.siteId === site.id);
      if (marker instanceof THREE.Mesh) this.updateGroundRing(marker, .6 + .4 * Math.max(0, Math.min(1, 1 - site.ticksRemaining / Math.max(1, site.totalTicks))));
    }
    for (const team of state.enemySapperTeams) {
      if (!team.plantPos || team.chargeId !== null) continue;
      const radius = CONFIG.enemySappers.radius * WORLD_UNITS_PER_PIXEL;
      const danger = new THREE.Mesh(drapedRingGeometry(state.terrain, team.plantPos, radius - .025, radius),
        this.basicMaterial(0xe4a052, .75));
      danger.name = 'sapper-target-warning'; danger.userData.teamId = team.id; this.stateFxGroup.add(danger);
      const sapper = state.units.find((unit) => unit.id === team.sapperId && unit.health > 0 && !unit.dead);
      if (!sapper) continue;
      const [x, y, z] = this.groundWorld(sapper.pos.x, sapper.pos.y);
      const marker = new THREE.Mesh(this.cachedGeometry('sapper-warning', () => new THREE.OctahedronGeometry(.10, 0)), this.basicMaterial(0xe4a052));
      marker.name = 'sapper-specialist-marker'; marker.userData.unitId = sapper.id; marker.position.set(x, y + 1, z); this.stateFxGroup.add(marker);
      if (team.plantTicks <= 0) continue;
      const fraction = team.plantTicks / (CONFIG.enemySappers.plantSeconds * CONFIG.tickRate);
      const back = new THREE.Mesh(this.cachedGeometry('sapper-planting-bar', () => new THREE.BoxGeometry(.8, .025, .07)), this.basicMaterial(0x302b25, .9));
      back.position.set(x, y + .85, z); this.stateFxGroup.add(back);
      const fill = new THREE.Mesh(back.geometry, this.basicMaterial(0xe4a052)); fill.name = 'sapper-planting-progress';
      fill.scale.x = fraction; fill.position.set(x - .4 * (1 - fraction), y + .87, z); this.stateFxGroup.add(fill);
    }
    for (const wire of state.barbedWire) {
      if (wire.cutTicks <= 0) continue;
      const fraction = Math.min(1, wire.cutTicks / (CONFIG.barbedWire.cutSeconds * CONFIG.tickRate));
      const width = CONFIG.barbedWire.halfLength * 2 * WORLD_UNITS_PER_PIXEL;
      const [x, y, z] = this.groundWorld(wire.pos.x, wire.pos.y);
      const back = new THREE.Mesh(this.cachedGeometry('wire-progress-back', () => new THREE.BoxGeometry(width, .025, .07)), this.basicMaterial(0x302b25, .9));
      back.position.set(x, y + .6, z); this.stateFxGroup.add(back);
      const fill = new THREE.Mesh(back.geometry, this.basicMaterial(0xe4a052));
      fill.name = 'wire-breach-progress'; fill.scale.x = fraction;
      fill.position.set(x - width * (1 - fraction) / 2, y + .62, z); this.stateFxGroup.add(fill);
    }
    for (const [key, view] of this.retainedFxViews) if (!this.retainedFxLive.has(key)) {
      this.retainedFxGroup.remove(view.group);
      this.clearGroup(view.group, true, false);
      this.retainedFxViews.delete(key);
    }
  }

  private drawAmbushArc(origin: Vec2, order: Pick<AmbushOrder, 'facing' | 'range' | 'arcDegrees'>, color: number, preview = false): void {
    const points = [new THREE.Vector3(...this.groundWorld(origin.x, origin.y, .07))];
    const half = order.arcDegrees * Math.PI / 360;
    // Both radial edges cross terrain too: a single segment from the soldier
    // to the perimeter can run straight through a ridge between its endpoints.
    const radialSteps = Math.max(1, Math.ceil(order.range / 2));
    const arcSteps = Math.max(32, Math.ceil(order.range * half * 2 / 2));
    const radialPoint = (angle: number, fraction: number) => new THREE.Vector3(...this.groundWorld(
      origin.x + Math.cos(angle) * order.range * fraction, origin.y + Math.sin(angle) * order.range * fraction, .07));
    for (let i = 1; i < radialSteps; i++) points.push(radialPoint(order.facing - half, i / radialSteps));
    for (let i = 0; i <= arcSteps; i++) {
      const angle = order.facing - half + half * 2 * i / arcSteps;
      points.push(new THREE.Vector3(...this.groundWorld(origin.x + Math.cos(angle) * order.range, origin.y + Math.sin(angle) * order.range, .07)));
    }
    for (let i = radialSteps - 1; i > 0; i--) points.push(radialPoint(order.facing + half, i / radialSteps));
    points.push(points[0]!.clone());
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineDashedMaterial({ color, transparent: true, opacity: .8, dashSize: .16, gapSize: .08, depthWrite: false }));
    line.name = preview ? 'ambush-arc-preview' : 'ambush-arc'; line.computeLineDistances();
    this.overlayGroup.add(line);
  }

  private drawPatrolArea(area: PatrolArea, color: number, unitId?: number): void {
    const corners = [area.min, { x: area.max.x, y: area.min.y }, area.max, { x: area.min.x, y: area.max.y }];
    const points: THREE.Vector3[] = [];
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 6));
      for (let step = 0; step < steps; step++) points.push(new THREE.Vector3(...this.groundWorld(from.x + (to.x - from.x) * step / steps, from.y + (to.y - from.y) * step / steps, .07)));
    });
    points.push(points[0]!.clone());
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineDashedMaterial({
      color, transparent: true, opacity: .85, dashSize: 1.5 * WORLD_UNITS_PER_PIXEL, gapSize: 4 * WORLD_UNITS_PER_PIXEL,
    }));
    line.computeLineDistances();
    line.userData.patrolUnitId = unitId;
    line.userData.patrolPreview = unitId === undefined;
    this.overlayGroup.add(line);
  }

  private animalView(species: Animal['species']): THREE.Group {
    const view = new THREE.Group(); view.userData.species = species;
    const legs: THREE.Mesh[] = [];
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(this.modelGeometry(new THREE.BoxGeometry(w, h, d)), this.material(color));
      mesh.position.set(x, y, z); view.add(mesh); return mesh;
    };
    let head: THREE.Mesh;
    if (species === 'camel') {
      const color = 0xb89b69, dark = 0x8b6f48;
      part(.5, .3, .28, 0, .68, 0, color);
      part(.26, .18, .24, -.05, .87, 0, color);
      part(.12, .42, .12, .25, .86, 0, color).rotation.z = -.25;
      head = part(.24, .15, .16, .38, 1.04, 0, color); head.rotation.z = -.08;
      part(.055, .1, .055, .3, .99, -.065, color); part(.055, .1, .055, .3, .99, .065, color);
      for (const x of [-.19, .19]) for (const z of [-.095, .095]) legs.push(part(.055, .54, .055, x, .27, z, color));
      part(.045, .28, .045, -.28, .56, 0, dark).rotation.z = .4;
    } else if (species === 'horse') {
      const color = 0x7b563b, dark = 0x3b2d23;
      part(.68, .34, .28, 0, .62, 0, color);
      part(.16, .38, .16, .27, .8, 0, color).rotation.z = -.35;
      head = part(.24, .16, .17, .44, .99, 0, color);
      part(.2, .06, .12, .32, .96, 0, dark);
      for (const x of [-.22, .22]) for (const z of [-.1, .1]) legs.push(part(.065, .46, .065, x, .23, z, color));
      part(.07, .3, .07, -.34, .52, 0, dark).rotation.z = .35;
    } else if (species === 'goat') {
      const color = 0xb2a587, dark = 0x6f6048;
      part(.38, .22, .22, 0, .38, 0, color);
      head = part(.18, .16, .15, .23, .5, 0, color);
      part(.035, .12, .035, .2, .61, -.04, dark).rotation.z = -.25;
      part(.035, .12, .035, .2, .61, .04, dark).rotation.z = -.25;
      part(.05, .09, .05, .27, .38, 0, dark);
      for (const x of [-.12, .12]) for (const z of [-.08, .08]) legs.push(part(.045, .24, .045, x, .12, z, color));
    } else {
      const large = species === 'cow';
      const color = large ? 0x827462 : species === 'sheep' ? 0xc7bda4 : 0x987950;
      part(large ? .7 : .48, large ? .36 : .27, large ? .35 : .25, 0, large ? .38 : .28, 0, color);
      head = part(.2, .2, .2, large ? .4 : .28, large ? .48 : .35, 0, color);
      for (const x of [-.22, .22]) for (const z of [-.11, .11]) legs.push(part(.06, .24, .06, x, .12, z, color));
    }
    view.userData.legs = legs; view.userData.head = head;
    return view;
  }

  private updateAnimals(state: SimState): void {
    const animals = state.animals ?? [];
    while (this.animalViews.length > animals.length) {
      const view = this.animalViews.pop()!;
      this.animalGroup.remove(view);
      this.clearGroup(view, true, false);
    }
    for (let i = 0; i < animals.length; i++) {
      const animal = animals[i]!;
      let view = this.animalViews[i];
      if (view && view.userData.species !== animal.species) {
        this.animalGroup.remove(view); this.clearGroup(view, true, false); view = undefined;
      }
      if (!view) {
        view = this.animalView(animal.species);
        this.animalViews[i] = view; this.animalGroup.add(view);
      }
      const [x, , z] = this.groundWorld(animal.pos.x, animal.pos.y);
      this.placeOnGround(view, x, 0, z);
      view.rotation.y = -animal.heading;
      const gait = this.prefs.reducedMotion ? 0 : Math.sin(this.effectTime * (animal.frightenedUntil > state.ticks ? 11 : 4) + i);
      const legs = view.userData.legs as THREE.Mesh[];
      for (const [j, leg] of legs.entries()) leg.rotation.z = gait * (j % 2 ? .24 : -.24);
      const head = view.userData.head as THREE.Mesh;
      head.rotation.z = .12 * gait;
    }
  }

  frame(state: SimState, alpha: number, preview: PreviewInfo | null, selection: readonly number[], dt: number, drag: DragRect | null = null): void {
    this.terrain = state.terrain;
    this.updateTacticalVisibility(state, selection);
    this.effectGroup.visible = this.prefs.particles;
    this.updateGroundImpacts(state);
    this.updateVehicleTracks(state);
    if (state.wrecks?.length || this.wreckage?.mesh.visible) {
      this.wreckage?.sync(state.wrecks ?? [], state.ticks, (x, y) => this.groundWorld(x, y), this.weatherBlend.rainIntensity);
    }
    const sky = celestialAtTick(state.ticks + alpha, state.dayNightStartTick);
    this.updateWeather(state.weather, sky, dt, state.ticks + alpha);
    this.updateUnits(state, alpha, selection, dt);
    this.updateAnimals(state);
    this.updateDamagedTrees(state);
    this.flushTracers();
    this.updateStateFx(state);
    const n = this.effectGroup.children.length;
    for (let i = n - 1; i >= 0; i--) {
      const object = this.effectGroup.children[i]!;
      const ttl = object.userData.ttl as number | undefined;
      if (ttl !== undefined) {
        object.userData.ttl = ttl - dt;
        if (ttl <= 0) {
          this.effectGroup.remove(object);
          if (object instanceof THREE.InstancedMesh) object.dispose();
          const effect = object as THREE.Mesh;
          if (effect.geometry && !this.sharedGeometries.includes(effect.geometry)) effect.geometry.dispose();
          if (effect.material && !this.sharedMaterials.includes(effect.material as THREE.Material)) (effect.material as THREE.Material).dispose();
        } else {
          // Pulses and blasts have local geometry centered on their position.
          // Tracers and arcs contain world coordinates: scaling them moves both
          // endpoints away from the map origin, detaching fire from its units.
          if (object instanceof THREE.InstancedMesh && (object.userData.earthDust || object.userData.woodSplinters)) {
            const elapsed = (object.userData.max as number) - ttl + dt, matrix = this.particleTransform;
            const velocity = object.userData.velocities as Float32Array, sizes = object.userData.sizes as Float32Array;
            for (let j = 0; j < object.count; j++) {
              matrix.position.set(velocity[j * 3]! * elapsed, Math.max(.025, velocity[j * 3 + 1]! * elapsed - 1.5 * elapsed * elapsed), velocity[j * 3 + 2]! * elapsed);
              if (object.userData.woodSplinters) {
                matrix.scale.set(sizes[j]! * .3, sizes[j]! * 1.6, sizes[j]! * .3); matrix.rotation.set(elapsed * 6 + j, j, elapsed * 4);
              } else { matrix.rotation.set(0, 0, 0); matrix.scale.setScalar(sizes[j]! * (1 + elapsed * .8)); }
              matrix.updateMatrix(); object.setMatrixAt(j, matrix.matrix);
            }
            object.instanceMatrix.needsUpdate = true;
          } else if (object instanceof THREE.Mesh) {
            const f = 1 - (ttl - dt) / (object.userData.max as number);
            const scale = object.name === 'terrain-blast'
              ? (this.prefs.reducedMotion ? 1 : .42 + 1.86 * (1 - (1 - Math.min(1, f)) ** 3))
              : 1 + Math.max(0, f) * 1.8;
            if (object.userData.groundRingCenter) this.updateGroundRing(object, scale);
            else if (!object.userData.fixedEffectScale) object.scale.setScalar(scale);
          }
          const mat = (object as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
          if (mat?.transparent) mat.opacity = Math.max(0, ttl / (object.userData.max as number)) * (object.userData.earthDust ? .6 : 1);
        }
      }
    }
    // Static zones change only when a run enters/leaves the crossing phase.
    const zoneKey = `${state.scheduler.phase}:${state.sectorCaptured}`;
    if (zoneKey !== this.zoneKey) { this.clearGroup(this.zoneGroup, true); this.zoneKey = ''; this.drawZones(state); }
    // Geometry depends on commands and cursor positions, not on render frequency.
    const overlayKey = JSON.stringify([preview, drag, state.units
      .filter((unit) => selection.includes(unit.id) && !unit.dead && unit.health > 0)
      .map((unit) => [unit.id, unit.roleDuty && [unit.roleDuty.kind, unit.roleDuty.origin, unit.roleDuty.target], unit.scoutReports, Math.floor(state.ticks / CONFIG.tickRate), unit.deployment && [unit.pos, unit.deployment.facing, unit.deployment.ticks === 0], unit.patrol && [unit.patrol.area, unit.patrol.mode], unit.ambush && !unit.ambush.triggered && !unit.crossed
        ? [unit.pos, unit.ambush.facing, unit.ambush.range, unit.ambush.arcDegrees, unit.ambush.prepTicks > 0] : null]),
      state.units.filter((unit) => unit.team === 'friendly' && unit.role === 'jeep_transport' && unit.jeepRoute && !unit.dead && unit.crossed !== true)
        .map((unit) => [unit.id, unit.jeepRoute!.dropoffs, unit.jeepRoute!.dropoffIndex])]);
    if (overlayKey !== this.overlayKey) {
      this.overlayKey = overlayKey;
      this.clearGroup(this.overlayGroup, true, false);
      for (const unit of state.units) {
        if (unit.ambush && !unit.ambush.triggered && selection.includes(unit.id) && unit.health > 0 && !unit.dead && !unit.crossed) {
          this.drawAmbushArc(unit.pos, unit.ambush, unit.ambush.prepTicks > 0 ? 0xa5ad98 : 0xe2c177);
        }
      }
      for (const unit of state.units) {
        const crew = crewTuning(unit);
        if (!crew || !unit.deployment || !selection.includes(unit.id) || unit.dead || unit.crossed || unit.path.length) continue;
        this.drawAmbushArc(unit.pos, { facing: unit.deployment.facing, range: getContent().weapons[unitDef(getContent(), unit.role, unit.team).weapon!]?.range ?? 300, arcDegrees: crew.arc },
          unit.deployment.ticks === 0 ? 0x9bbf8a : 0xc6a568);
      }
      for (const unit of state.units) {
        if (!selection.includes(unit.id) || unit.dead || unit.crossed || unit.health <= 0) continue;
        const duty = unit.roleDuty;
        if (duty) {
          const radius = duty.kind === 'supply' ? 90 : duty.kind === 'observe' ? unit.buildingPosition ? 620 : 540 : duty.kind === 'suppress' ? 55 : 160;
          const center = duty.target ?? unit.pos;
          const ring = new THREE.Mesh(drapedRingGeometry(state.terrain, center, radius * WORLD_UNITS_PER_PIXEL - .025, radius * WORLD_UNITS_PER_PIXEL), this.basicMaterial(duty.kind === 'suppress' ? 0xe4a052 : 0x8bbfb4, .55));
          ring.name = 'role-ability-radius'; this.overlayGroup.add(ring);
        }
        for (const report of unit.scoutReports ?? []) {
          const age = (state.ticks - report.tick) / CONFIG.tickRate;
          if (age > 12) continue;
          const marker = new THREE.Mesh(drapedRingGeometry(state.terrain, report.pos, .21, .29), this.basicMaterial(0xe4a052, Math.max(.15, 1 - age / 12)));
          marker.name = 'last-observed-contact'; marker.userData.reportAgeSeconds = age; this.overlayGroup.add(marker);
        }
      }
      for (const unit of state.units) {
        const route = unit.jeepRoute;
        if (!route || unit.team !== 'friendly' || unit.role !== 'jeep_transport' || unit.dead || unit.crossed || unit.health <= 0) continue;
        const drawZone = (zone: { pos: { x: number; y: number }; radius: number }, color: number, rings: number, active: boolean): void => {
          const outer = zone.radius * WORLD_UNITS_PER_PIXEL;
          for (let ring = 0; ring < rings; ring++) {
            const r = Math.max(.03, outer - ring * .09);
            const mesh = new THREE.Mesh(drapedRingGeometry(state.terrain, zone.pos, Math.max(.01, r - .045), r), this.basicMaterial(color, active ? .9 : .48));
            mesh.name = 'jeep-route-zone'; this.overlayGroup.add(mesh);
          }
        };
        const colors = [0x6fa8dc, 0xe4a052, 0xb58bd6, 0xe28b9c];
        route.dropoffs.forEach((zone, index) => drawZone(zone,
          colors[index] ?? 0x9bbf8a, index + 1, route.dropoffs.length >= 2 && route.dropoffIndex === index));
      }
      const patrolAreas = new Set<string>();
      for (const unit of state.units) {
        if (!unit.patrol || !selection.includes(unit.id) || unit.dead || unit.health <= 0) continue;
        const key = JSON.stringify([unit.patrol.area, unit.patrol.mode ?? 'patrol']);
        if (patrolAreas.has(key)) continue;
        patrolAreas.add(key);
        this.drawPatrolArea(unit.patrol.area, unit.patrol.mode === 'defend' ? 0x6fa8dc : 0x9bbf8a, unit.id);
      }
      if (preview) {
        const color = preview.valid ? (preview.kind === 'defend' ? 0x6fa8dc : 0x8dbb7a) : 0xc95642;
        for (const arc of preview.ambushArcs ?? []) this.drawAmbushArc(arc.origin, arc, color, true);
        if (preview.patrolArea) this.drawPatrolArea(preview.patrolArea, color);
        const ghost: THREE.Mesh<THREE.BufferGeometry> = new THREE.Mesh(drapedRingGeometry(state.terrain, preview.pos, 0, .31, .08), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false })); ghost.name = 'placement-preview'; this.overlayGroup.add(ghost);
        if (preview.kind === 'barbedWire') {
          ghost.geometry.dispose();
          const width = CONFIG.barbedWire.halfLength * 2, depth = CONFIG.barbedWire.halfDepth * 2;
          ghost.geometry = heightfieldGeometry(state.terrain, { x: preview.pos.x - width / 2, y: preview.pos.y - depth / 2, width, height: depth }, 2).translate(0, .08, 0);
          ghost.name = 'wire-placement-preview';
        }
        if (preview.engineerRange && preview.engineerPos) { const range = new THREE.Mesh(drapedRingGeometry(this.terrain, preview.engineerPos, preview.engineerRange * WORLD_UNITS_PER_PIXEL - .035, preview.engineerRange * WORLD_UNITS_PER_PIXEL), new THREE.MeshBasicMaterial({ color: 0xb9bb83, transparent: true, opacity: .72, side: THREE.DoubleSide, depthWrite: false })); this.overlayGroup.add(range); }
        if (preview.kind === 'satchel') {
          const radius = CONFIG.satchel.radius * WORLD_UNITS_PER_PIXEL;
          const danger = new THREE.Mesh(drapedRingGeometry(state.terrain, preview.pos, radius - .025, radius), new THREE.MeshBasicMaterial({ color: 0xd65c43, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }));
          danger.name = 'satchel-blast-preview'; this.overlayGroup.add(danger);
        }
        const radius = preview.kind === 'suppress' ? 55 : preview.kind === 'jeepRoute' ? CONFIG.jeepTransport.routeZoneRadius : preview.kind === 'artillery' ? CONFIG.artillery.radius : preview.kind === 'airSupport' ? CONFIG.airSupport.radius
          : preview.kind === 'flare' ? CONFIG.flare.radius : preview.kind === 'smoke' ? CONFIG.smoke.radius : 0;
        const targets = preview.kind === 'airSupport' ? Array.from({ length: CONFIG.airSupport.bombCount }, (_, index) => ({ x: preview.pos.x + (index - (CONFIG.airSupport.bombCount - 1) / 2) * CONFIG.airSupport.bombSpacing, y: preview.pos.y })) : [preview.pos];
        if (radius > 0) for (const target of targets) {
          const range = new THREE.Mesh(drapedRingGeometry(state.terrain, target, radius * WORLD_UNITS_PER_PIXEL - .04, radius * WORLD_UNITS_PER_PIXEL), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
          range.name = 'support-radius-preview'; range.renderOrder = 99; this.overlayGroup.add(range);
        }
        if (['sandbag', 'shelter', 'trench', 'bunker', 'mortarPit', 'bridge'].includes(preview.kind)) {
          const width = preview.kind === 'trench' ? CONFIG.trench.halfLength * 2 : preview.kind === 'shelter' ? CONFIG.shelter.halfLength * 2 : preview.kind === 'bridge' ? (preview.bridgeHalfWidth ?? 12) * 2 : 32;
          const depth = preview.kind === 'bridge' ? (preview.bridgeHalfLength ?? 24) * 2 : preview.kind === 'shelter' ? CONFIG.shelter.halfDepth * 2 : preview.kind === 'trench' ? 24 : 20;
          const horizontal = preview.kind === 'bridge' && preview.bridgeAxis === 'horizontal';
          const footprintWidth = horizontal ? depth : width, footprintDepth = horizontal ? width : depth;
          ghost.geometry.dispose();
          ghost.geometry = heightfieldGeometry(state.terrain, {
            x: preview.pos.x - footprintWidth / 2, y: preview.pos.y - footprintDepth / 2,
            width: footprintWidth, height: footprintDepth,
          }, 2).translate(0, .08, 0);
          ghost.name = `${preview.kind}-placement-preview`;
        }
      }
      if (drag) {
        const centerX = (drag.x0 + drag.x1) / 2, centerY = (drag.y0 + drag.y1) / 2;
        const width = Math.abs(drag.x1 - drag.x0), height = Math.abs(drag.y1 - drag.y0);
        const box = new THREE.Mesh(heightfieldGeometry(state.terrain, { x: centerX - width / 2, y: centerY - height / 2, width, height }).translate(0, .04, 0), new THREE.MeshBasicMaterial({ color: 0xc4d4b1, transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false }));
        this.overlayGroup.add(box);
        const corners = [{ x: drag.x0, y: drag.y0 }, { x: drag.x1, y: drag.y0 }, { x: drag.x1, y: drag.y1 }, { x: drag.x0, y: drag.y1 }];
        const points: THREE.Vector3[] = [];
        corners.forEach((from, i) => {
          const to = corners[(i + 1) % corners.length]!;
          const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 6));
          for (let step = 0; step < steps; step++) points.push(new THREE.Vector3(...this.groundWorld(from.x + (to.x - from.x) * step / steps, from.y + (to.y - from.y) * step / steps, .05)));
        });
        this.overlayGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xd8e6c6 })));
      }
    }
    if (this.shakeTime > 0 && !this.cleanView) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const amount = this.shakeTime * this.shakeMag * WORLD_UNITS_PER_PIXEL;
      this.positionCamera(Math.sin(this.effectTime * 83) * amount, Math.cos(this.effectTime * 71) * amount);
    } else {
      this.positionCamera();
      this.shakeMag = 0;
    }
    this.unitBatches.sync(this.unitGroup);
    this.foliageWind.time.value = this.effectTime;
    const weather = this.weatherBlend;
    this.foliageWind.strength.value = this.prefs.reducedMotion || !this.prefs.weatherEffects ? 0
      : (.023 + Math.max(weather.rainIntensity, weather.snowIntensity ?? 0) * .044) * weather.gust
        * (this.prefs.graphics === 'auto' ? this.resolution.scale : 1);
    this.camera.updateMatrixWorld();
    const particles = this.prefs.particles && !this.prefs.reducedMotion;
    const quality = this.prefs.graphics === 'auto' ? this.resolution.scale : this.prefs.graphics === 'low' ? .5 : 1;
    const budget = quality * Math.min(1, .65 + .2 * this.camera.zoom);
    this.foliageWind.advance(dt, particles);
    this.groundLights.begin(budget);
    for (const flare of state.flares) {
      if ((flare.pendingTicksRemaining ?? 0) > 0) continue;
      const [x, , z] = simulationToWorld(flare.pos.x, flare.pos.y, 0, this.fieldBounds);
      this.groundLights.add(x, z, flare.radius * WORLD_UNITS_PER_PIXEL, -(.08 + .7 * sky.darkness));
    }
    for (const fire of state.campfires) {
      const [x, , z] = simulationToWorld(fire.pos.x, fire.pos.y, 0, this.fieldBounds);
      this.groundLights.add(x, z, fire.radius * WORLD_UNITS_PER_PIXEL, .12 + .5 * sky.darkness);
    }
    this.groundLights.animate(dt, particles);
    this.aftermath.update(dt, particles, budget, this.groundLights, weather.rainIntensity);
    this.blastClouds?.update(dt, particles);
    this.movementEffects.update(state, this.unitViews, this.camera, dt, particles, budget, this.foliageWind);
    this.zoneGroup.visible = this.overlayGroup.visible = !this.cleanView;
    this.renderer.render(this.scene, this.camera);
    this.updateFieldMarkers(state, selection);
  }

  private placeMarker(marker: HTMLElement): void {
    const point = this.markerPoint.project(this.camera);
    marker.style.left = String((point.x + 1) * 50) + '%';
    marker.style.top = String((1 - point.y) * 50) + '%';
  }

  private updateFieldMarkers(state: SimState, selection: readonly number[]): void {
    for (const unit of state.units) {
      const root = this.unitViews.get(unit.id);
      if (unit.team !== 'friendly' || !root) continue;
      let marker = this.friendlyMarkers.get(unit.id);
      if (!marker) {
        marker = document.createElement('i');
        marker.className = 'friendly-marker';
        marker.dataset.unitId = String(unit.id);
        this.markerLayer.append(marker);
        this.friendlyMarkers.set(unit.id, marker);
      }
      marker.classList.toggle('selected', selection.includes(unit.id));
      marker.classList.toggle('located', this.hoveredSoldier === unit.id);
      root.getWorldPosition(this.markerPoint);
      this.placeMarker(marker);
    }
    for (const [id, marker] of this.friendlyMarkers) {
      if (this.unitViews.has(id)) continue;
      marker.remove();
      this.friendlyMarkers.delete(id);
    }
    const liveRoutes = new Set<string>();
    for (const unit of state.units) {
      const route = unit.jeepRoute;
      if (!route || unit.team !== 'friendly' || unit.role !== 'jeep_transport' || unit.dead || unit.crossed || unit.health <= 0) continue;
      const placeZoneMarker = (key: string, label: string, className: string, zone: { pos: Vec2 }): void => {
        liveRoutes.add(key);
        let marker = this.routeMarkers.get(key);
        if (!marker) {
          marker = document.createElement('i');
          this.markerLayer.append(marker);
          this.routeMarkers.set(key, marker);
        }
        marker.className = `jeep-route-marker ${className}`;
        marker.textContent = label;
        this.markerPoint.set(...this.groundWorld(zone.pos.x, zone.pos.y, .3));
        this.placeMarker(marker);
      };
      route.dropoffs.forEach((zone, index) => placeZoneMarker(`${unit.id}:D${index + 1}`, `D${index + 1}`, `dropoff dropoff-${index + 1}`, zone));
    }
    for (const [key, marker] of this.routeMarkers) {
      if (liveRoutes.has(key)) continue;
      marker.remove();
      this.routeMarkers.delete(key);
    }
    const cell = state.scheduler.deploymentCell;
    this.deploymentMarker.hidden = cell === undefined || state.scheduler.phase !== 'prep';
    if (cell !== undefined && !this.deploymentMarker.hidden) {
      const { cols, cell: size } = state.terrain;
      const x = (cell % cols + .5) * size;
      const y = (Math.floor(cell / cols) + .5) * size;
      this.markerPoint.set(...this.groundWorld(x, y));
      this.placeMarker(this.deploymentMarker);
    }
  }

  shake(magnitude: number, duration: number, origin?: Vec2): void {
    if (this.prefs.reducedMotion || !this.prefs.screenShake || this.cleanView) return;
    if (origin) {
      const [x, , z] = simulationToWorld(origin.x, origin.y, 0, this.fieldBounds);
      const distance = Math.hypot(x - this.cameraPanX, z - this.cameraPanZ) * this.camera.zoom;
      magnitude *= 1 / (1 + distance * distance / 180);
    }
    this.shakeMag = Math.max(this.shakeMag, magnitude);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }
  getShakeMagnitude(): number { return this.shakeMag; }
  destroy(): void {
    this.field.remove(this.movementEffects.mesh);
    this.movementEffects.dispose();
    this.markerLayer.remove();
    this.routeMarkers.clear();
    this.unitBatches.clear();
    this.retainedFxViews.clear();
    this.retainedFxLive.clear();
    this.lighting.dispose();
    this.clearGroup(this.field, true);
    for (const geometry of this.sharedGeometries) geometry.dispose();
    for (const material of this.sharedMaterials) { const map = (material as THREE.MeshStandardMaterial).map; map?.dispose(); material.dispose(); }
    this.sharedGeometries.length = 0; this.sharedMaterials.length = 0;
    this.geometryCache.clear();
    this.infantryDetailSetters.clear();
    this.basicMaterialCache.clear();
    this.materialCache.clear();
    this.renderer.dispose();
  }
}
