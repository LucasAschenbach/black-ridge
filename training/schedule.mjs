export function schedule(names) {
  if (names.length < 2 || new Set(names).size !== names.length)
    throw Error("Invalid roster");
  // Preserve the original IDs and seeds. Append new edges after the full
  // schedule of the preceding even field, rather than rotating a larger ring.
  const ring = names.slice(0, Math.min(14, names.length - (names.length % 2)));
  const jobs = [];
  const edges = [];
  for (let round = 0; round < ring.length - 1; round++) {
    for (let i = 0; i < ring.length / 2; i++)
      edges.push([ring[i], ring.at(-1 - i)]);
    ring.splice(1, 0, ring.pop());
  }
  function append(pairs) {
    for (let pass = 0; pass < 20; pass++)
      pairs.forEach(([a, b], k) => {
        const j = (pass + k) % 20;
        for (const mode of ["tdm", "hardpoint"]) {
          const id = jobs.length;
          jobs.push({
            id,
            a,
            b,
            pass,
            mode,
            operator: j % 4,
            zone: j % 5,
            seed: 2017000000 + ((id * 104729) % 40000009),
          });
        }
      });
  }
  append(edges);
  for (let i = ring.length; i < names.length; i++)
    append(names.slice(0, i).map((name) => [names[i], name]));
  return jobs;
}
