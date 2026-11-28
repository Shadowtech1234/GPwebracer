export const practiceCircuit = {
  name: 'Meadow Circuit',
  scale: 2.5,

  //each side has four straights followed by a 60-degree bend
  segments: Array.from(
    { length: 6 },
    () => ['straight', 'straight', 'straight', 'straight', 'gentle'],
  ).flat(),

  spawn: {
    x: 0.5,
    z: 0,
    heading: 0,
  },
};
