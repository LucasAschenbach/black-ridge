// Three stringers with fork openings underneath the deck.
export function pallet(yard, box, wood) {
  for (const z of [-0.51, 0, 0.51]) {
    box(yard, wood, 0, 0.0125, z, 1.31, 0.025, 0.14);
    for (const x of [-0.51, 0, 0.51])
      box(yard, wood, x, 0.064, z, 0.14, 0.078, 0.14);
  }
  for (let i = -3; i <= 3; i++)
    box(yard, wood, i * 0.19, 0.124, 0, 0.17, 0.042, 1.31);
}
