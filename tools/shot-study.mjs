// The browser profiler imports this after the game poses all four kits.
// Compare the full ordered result of each query with the original Three
// implementation, outside the measured interval.
import { Raycaster, Vector3 } from "three";

export function checkShots(camera, pool, cover, original, traceVolley) {
  const actors = pool.slice(0, 4).map((f) => f.root);
  const ray = new Raycaster(camera.position.clone());
  const jobs = [];
  for (const actor of actors)
    for (const y of [1.32, 0.9, 1.66]) {
      const directions = Array.from({ length: 9 }, (_, j) =>
        new Vector3()
          .set(0.13 * Math.sin(j * 3), y + 0.12 * Math.cos(j * 0.8), 0)
          .add(actor.position)
          .sub(ray.ray.origin)
          .normalize(),
      );
      jobs.push({
        directions,
        range: actor.position.distanceTo(ray.ray.origin),
      });
    }

  const results = {};
  for (const [label, roots] of [
    ["actors", actors],
    ["cover", cover],
  ]) {
    let count = 0,
      total = 0;
    const restore = [];
    const expected = [];
    function trace(job, output) {
      ray.far = roots === actors ? Infinity : job.range;
      traceVolley(ray, () => {
        for (const r of job.directions) {
          ray.ray.direction.copy(r);
          const hits = ray.intersectObjects(roots, true);
          if (output)
            output.push(
              hits.map((h) => JSON.stringify({ ...h, object: h.object.id })),
            );
        }
      });
    }
    for (const job of jobs) {
      trace(job, expected);
      const samples = [];
      for (let i = 0; i < 13; i++) {
        const start = performance.now();
        trace(job);
        samples.push(performance.now() - start);
      }
      total += samples.sort((a, b) => a - b)[6];
    }
    try {
      for (const root of roots)
        root.traverse((o) => {
          const native = original.get(o);
          if (!native || native === o.raycast) return;
          const { raycast, boundingSphere } = o;
          restore.push(() => {
            o.raycast = raycast;
            if (o.isSkinnedMesh) o.boundingSphere = boundingSphere;
          });
          o.raycast = native;
          if (o.isSkinnedMesh) o.boundingSphere = null;
        });
      if (!restore.length) throw Error("No indexed meshes for " + label);
      const reference = [];
      for (const job of jobs) trace(job, reference);
      for (const [i, hits] of reference.entries()) {
        if (
          hits.length !== expected[i].length ||
          hits.some((v, j) => v !== expected[i][j])
        )
          throw Error(label + " ray " + i + " differs from the original mesh");
        count += hits.length;
      }
    } finally {
      for (const reset of restore) reset();
    }
    results[label] = {
      rays: expected.length,
      hits: count,
      sumMedianMs: +total.toFixed(2),
    };
  }
  return results;
}
