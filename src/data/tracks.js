// Axial hex-grid waypoints. The narrow return at (7, 3) is a 180-degree
// hairpin built from consecutive 120- and 60-degree left turns.
const waypoints = [
  [0, 0], [10, 0], [10, 5], [4, 5], [4, 3], [7, 3],
  [7, 2], [1, 2], [1, 7], [-3, 7], [-3, 0],
];
const directions = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const cells = [];

for (let index = 0; index < waypoints.length; index++) {
  const [q, r] = waypoints[index];
  const [nextQ, nextR] = waypoints[(index + 1) % waypoints.length];
  const distance = Math.max(Math.abs(nextQ - q), Math.abs(nextR - r));
  const stepQ = (nextQ - q) / distance;
  const stepR = (nextR - r) / distance;
  if (!directions.some(([dq, dr]) => dq === stepQ && dr === stepR)) {
    throw new Error('Track waypoints must follow a hex-grid direction.');
  }
  for (let step = 0; step < distance; step++) {
    cells.push([q + stepQ * step, r + stepR * step]);
  }
}
if (new Set(cells.map((cell) => cell.join(','))).size !== cells.length) {
  throw new Error('Track layout reuses a tile cell.');
}

function directionBetween(from, to) {
  return directions.findIndex(([q, r]) => q === to[0] - from[0] && r === to[1] - from[1]);
}
const turnTiles = {
  0: 'straight', 1: 'gentleRight', 2: 'sharpRight',
  '-1': 'gentleLeft', '-2': 'sharpLeft',
};

export const practiceCircuit = {
  name: 'Meadow Handling Circuit',
  scale: 2.5,
  cells,
  segments: cells.map((cell, index) => {
    const incoming = directionBetween(cells[(index + cells.length - 1) % cells.length], cell);
    const outgoing = directionBetween(cell, cells[(index + 1) % cells.length]);
    const turn = ((outgoing - incoming + 9) % 6) - 3;
    const tile = turnTiles[turn];
    if (!tile) throw new Error('A tile cannot make a direct U-turn.');
    return tile;
  }),
  spawn: { x: 0.5, z: 0, heading: 0 },
};

export const sweeperCircuit = {
  name: 'Meadow Sweepers',
  straightLength: 24,
  radius: 11,
  roadWidth: 1.35,
};
