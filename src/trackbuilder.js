import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

//coordinates measured from the supplied GLB models
//both tiles enter from their left edge, traveling along +X
const tileDefinitions = {
  straight: {
    entry: new THREE.Vector3(-0.5, 0, 0),
    exit: new THREE.Vector3(0.5, 0, 0),
    turn: 0,
  },

  gentle: {
    entry: new THREE.Vector3(-0.5, 0, 0),
    exit: new THREE.Vector3(0.25, 0, Math.sqrt(3) / 4),
    turn: -Math.PI / 3,
  },
  gentleRight: {
    entry: new THREE.Vector3(-0.5, 0, 0),
    exit: new THREE.Vector3(0.25, 0, Math.sqrt(3) / 4),
    turn: -Math.PI / 3, model: 'gentle', radius: Math.sqrt(3) / 2,
  },
  gentleLeft: {
    entry: new THREE.Vector3(-0.5, 0, 0),
    exit: new THREE.Vector3(0.25, 0, -Math.sqrt(3) / 4),
    turn: Math.PI / 3, model: 'gentle', mirror: true, radius: Math.sqrt(3) / 2,
  },
  sharpRight: {
    entry: new THREE.Vector3(-0.5, 0, 0),
    exit: new THREE.Vector3(-0.25, 0, Math.sqrt(3) / 4),
    turn: -Math.PI * 2 / 3, model: 'sharp', radius: Math.sqrt(3) / 6,
  },
  sharpLeft: {
    entry: new THREE.Vector3(-0.5, 0, 0),
    exit: new THREE.Vector3(-0.25, 0, -Math.sqrt(3) / 4),
    turn: Math.PI * 2 / 3, model: 'sharp', mirror: true, radius: Math.sqrt(3) / 6,
  },
};

function addScenery(group, bounds, isOnRoad) {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());

  //shared geometry and materials keep these trees inexpensive
  const trunkGeometry = new THREE.CylinderGeometry(
    0.025, 0.035, 0.18, 5,
  );

  const leavesGeometry = new THREE.ConeGeometry(0.18, 0.5, 6);

  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: 0x725039,
    roughness: 1,
  });

  const leavesMaterial = new THREE.MeshStandardMaterial({
    color: 0x28633d,
    roughness: 1,
    flatShading: true,
  });

  const outerRadius = Math.hypot(size.x, size.z) / 2 + 0.8;

  const rings = [
    { radius: 1.4, count: 10 },
    { radius: outerRadius, count: 18 },
  ];

  for (const ring of rings) {
    for (let index = 0; index < ring.count; index++) {
      const angle = (index / ring.count) * Math.PI * 2;

      const tree = new THREE.Group();

      tree.position.set(
        center.x + Math.cos(angle) * ring.radius,
        0,
        center.z + Math.sin(angle) * ring.radius,
      );

      // Keep decorative trees clear of the concave circuit and its edges.
      const clearance = 0.4;
      if ([[0, 0], [clearance, 0], [-clearance, 0], [0, clearance], [0, -clearance]]
        .some(([x, z]) => isOnRoad(new THREE.Vector3(tree.position.x + x, 0, tree.position.z + z)))) {
        continue;
      }

      const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
      trunk.position.y = 0.09;

      const leaves = new THREE.Mesh(leavesGeometry, leavesMaterial);
      leaves.position.y = 0.4;

      tree.add(trunk, leaves);
      tree.scale.setScalar(0.8 + (index % 4) * 0.15);
      tree.rotation.y = angle;

      group.add(tree);
    }
  }
}

export function buildCircuit(models, definition) {
  const scale = definition.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('Circuit scale must be a positive number.');
  }

  const group = new THREE.Group();
  group.name = definition.name;

  const roadMeshes = [];
  const centerline = [];
  const cursor = new THREE.Vector3();
  const rotatedEntry = new THREE.Vector3();

  let heading = 0;

  for (const type of definition.segments) {
    const tileDefinition = tileDefinitions[type];
    const model = models[tileDefinition?.model ?? type];

    if (!tileDefinition || !model) {
      throw new Error(`Unknown or unloaded track tile: ${type}`);
    }

    const placement = new THREE.Group();
    placement.rotation.y = heading;

    //move this tile so its rotated entry meets the previous exit
    rotatedEntry
      .copy(tileDefinition.entry)
      .applyAxisAngle(UP, heading);

    placement.position.copy(cursor).sub(rotatedEntry);
    const visual = new THREE.Group();
    if (tileDefinition.mirror) visual.scale.z = -1;
    visual.add(model.clone(true));
    placement.add(visual);

    group.add(placement);
    placement.updateMatrixWorld(true);

    // Track reference samples support geometry checks and later checkpoints.
    const rightTurn = tileDefinition.turn < 0 ? 1 : -1;
    const radius = tileDefinition.radius ?? Math.sqrt(3) / 2;
    const arc = Math.abs(tileDefinition.turn);
    for (let sample = 0; sample <= 24; sample++) {
      const t = sample / 24;
      const local = arc === 0
        ? new THREE.Vector3(-0.5 + t, 0, 0)
        : new THREE.Vector3(
          -0.5 + Math.sin(arc * t) * radius,
          0, rightTurn * radius * (1 - Math.cos(arc * t)),
        );
      centerline.push({
        position: placement.localToWorld(local).multiplyScalar(scale),
        heading: heading + tileDefinition.turn * t,
        curvature: arc === 0 ? 0 : -rightTurn / (radius * scale),
      });
    }

    placement.traverse((object) => {
      if (!object.isMesh) return;

      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];

      //"Asphault" is the spelling used inside these GLB assets idk why
      if (materials.some((material) => material.name === 'Asphault')) {
        roadMeshes.push(object);
      }
    });

    //convert the local exit into the next world space connection
    cursor.copy(placement.localToWorld(tileDefinition.exit.clone()));
    heading += tileDefinition.turn;
  }

  const headingError = Math.abs(
    Math.atan2(Math.sin(heading), Math.cos(heading)),
  );

  if (cursor.length() > 0.0001 || headingError > 0.0001) {
    throw new Error('Circuit does not close. Check its tile sequence.');
  }

  if (roadMeshes.length === 0) {
    throw new Error('No asphalt meshes were found.');
  }

  group.scale.setScalar(scale);
  group.updateMatrixWorld(true);

  //reject distant road sections before doing triangle raycasts.
  const roadSections = roadMeshes.map((mesh) => ({
    mesh,
    bounds: new THREE.Box3().setFromObject(mesh),
  }));
  const candidates = [];

  const raycaster = new THREE.Raycaster();
  raycaster.ray.direction.set(0, -1, 0);
  raycaster.far = 2;

  const hits = [];

  function isOnRoad(position) {
    //cast downward onto asphalt only, grass and trees do not count
    raycaster.ray.origin.set(position.x, 1, position.z);

    hits.length = 0;
    candidates.length = 0;
    for (const section of roadSections) {
      const { min, max } = section.bounds;
      if (
        position.x >= min.x - 0.00001 &&
        position.x <= max.x + 0.00001 &&
        position.z >= min.z - 0.00001 &&
        position.z <= max.z + 0.00001
      ) {
        candidates.push(section.mesh);
      }
    }
    raycaster.intersectObjects(candidates, false, hits);

    if (hits.length > 0) return true;

    //imported triangle edges can leave numerical cracks exactly at a seam
    //a microscopic tolerance prevents a tire flickering onto grass there
    if (candidates.length === 0) return false;
    for (const [x, z] of [[0.000001, 0], [-0.000001, 0], [0, 0.000001], [0, -0.000001]]) {
      raycaster.ray.origin.set(position.x + x, 1, position.z + z);
      raycaster.intersectObjects(candidates, false, hits);
      if (hits.length > 0) return true;
    }
    return false;
  }

  const bounds = new THREE.Box3().setFromObject(group);
  const scenery = new THREE.Group();
  addScenery(scenery, bounds, isOnRoad);
  // Scenery was generated in world coordinates; place it under the scaled root.
  scenery.scale.setScalar(1 / scale);
  group.add(scenery);
  group.updateMatrixWorld(true);

  return {
    group,
    isOnRoad,
    centerline,
    bounds,
    spawn: {
      ...definition.spawn,
      x: definition.spawn.x * scale,
      z: definition.spawn.z * scale,
    },
  };
}

export function buildSweeperCircuit({ name, straightLength, radius, roadWidth }) {
  const group = new THREE.Group();
  group.name = name;

  const halfStraight = straightLength / 2;
  const halfWidth = roadWidth / 2;
  const centerline = [];
  const vertices = [];
  const indices = [];

  function addSample(x, z, angle, curvature) {
    centerline.push({
      position: new THREE.Vector3(x, 0, z),
      heading: -angle,
      curvature,
    });

    const normalX = -Math.sin(angle) * halfWidth;
    const normalZ = Math.cos(angle) * halfWidth;
    vertices.push(
      x - normalX, 0, z - normalZ,
      x + normalX, 0, z + normalZ,
    );
  }

  const straightSteps = Math.ceil(straightLength / 0.25);
  const turnSteps = Math.ceil(Math.PI * radius / 0.25);

  // Build one straight and one semicircle on each side of the loop.
  for (let end = 0; end < 2; end++) {
    const direction = end === 0 ? 1 : -1;

    for (let i = 0; i < straightSteps; i++) {
      const x = direction * (-halfStraight + i * straightLength / straightSteps);
      addSample(x, end * 2 * radius, end * Math.PI, 0);
    }

    for (let i = 0; i < turnSteps; i++) {
      const angle = (end + i / turnSteps) * Math.PI;
      const x = direction * halfStraight + radius * Math.sin(angle);
      const z = radius * (1 - Math.cos(angle));
      addSample(x, z, angle, -1 / radius);
    }
  }

  // Join each pair of road edges to the next, wrapping around at the end.
  const count = centerline.length;
  for (let i = 0; i < count; i++) {
    const a = i * 2;
    const b = ((i + 1) % count) * 2;
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }

  // Start the driving route halfway down the first straight.
  centerline.push(...centerline.splice(0, Math.floor(straightSteps / 2)));
  centerline.push(centerline[0]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x40434a,
    roughness: 1,
  })));

  function isOnRoad({ x, z }) {
    const closestX = THREE.MathUtils.clamp(x, -halfStraight, halfStraight);
    const distance = Math.hypot(x - closestX, z - radius);
    return Math.abs(distance - radius) <= halfWidth;
  }

  const bounds = new THREE.Box3().setFromObject(group);
  addScenery(group, bounds, isOnRoad);

  const { x, z } = centerline[0].position;
  return { group, bounds, centerline, isOnRoad, spawn: { x, z, heading: 0 } };
}
