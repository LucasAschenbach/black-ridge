// An individual bot's suspicions about *places*. Blips are anonymous and
// sampled only at shot time. Never use a post as a sighting or an aim target.
const near = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= 2.35 ** 2;
const memory = 21,
  laneMemory = 46;
// When two unconfirmed leads compete for space, keep a firsthand
// encounter for six extra seconds relative to a stray blip.
const recency = (q) => q.time + (q.fought && q.ready === Infinity ? 6 : 0);

export function makePosts(history, open, patience) {
  const posts = (history.posts ??= []);
  const delay = 0.28 + patience * 0.32;

  function expire() {
    for (let i = posts.length - 1; i >= 0; i--) {
      const post = posts[i];
      if (
        history.time - post.time >
        (post.fought && post.ready < Infinity ? laneMemory : memory)
      )
        posts.splice(i, 1);
    }
  }

  function evidence(at, id, fought = false) {
    expire();
    const now = history.time;
    let post = posts.find(
      (q) => near(q, at) && (id == null || q.id == null || q.id === id),
    );
    if (!post) {
      // Fix the centre at the first sample. A runner firing as they move
      // cannot drag the cluster across the map. Avoid rounding into a wall.
      const x = Math.round(at.x / 1.5) * 1.5,
        z = Math.round(at.z / 1.5) * 1.5;
      const centre = open(x, z, 0.38)
        ? { x, z }
        : { x: Math.round(at.x * 2) / 2, z: Math.round(at.z * 2) / 2 };
      if (posts.length >= 8) {
        // A nearby firefight can flood the map with incidental blips.
        // Preserve recent firsthand encounters even before a second visit.
        posts.sort(
          (a, b) =>
            +(b.ready === Infinity) - +(a.ready === Infinity) ||
            recency(a) - recency(b),
        );
        posts.shift();
      }
      post = { ...centre, first: now, ready: Infinity, retry: 0, attempts: 0 };
      posts.push(post);
    }
    if (id != null) post.id = id;
    post.time = now;
    if (fought) {
      post.fought = true;
      post.bearing = (Math.round((at.bearing * 4) / Math.PI) * Math.PI) / 4;
    }
    // A burst, a single kill or a momentary stop is weak evidence.
    if (
      now - post.first >= (post.fought ? 1.85 : 2.8) &&
      post.ready === Infinity
    )
      post.ready = now + delay;
  }

  function forget(id, sight) {
    for (let i = posts.length - 1; i >= 0; i--) {
      const q = posts[i];
      if (
        q.id === id &&
        (!sight || Math.hypot(q.x - sight.x, q.z - sight.z) > 4)
      )
        posts.splice(i, 1);
    }
  }
  function sighting(sight, holding) {
    forget(sight.id, sight);
    if (holding) evidence(sight, sight.id);
    else {
      // Bind a blip to a player only if that bot actually sees them there.
      const q = posts.find((v) => near(v, sight));
      if (
        q &&
        q.id == null &&
        (q.ready <= history.time || history.time - q.time < 1.15)
      )
        q.id = sight.id;
    }
  }
  function best(p, glance = false, clear) {
    expire();
    let top,
      score = Infinity;
    for (const q of posts) {
      if (
        history.time < q.ready ||
        (!glance &&
          (history.time < q.retry || history.time - q.time > memory - 2))
      )
        continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      const cost = d + (history.time - q.time) * 1.3 - (q.fought ? 8 : 0);
      if (d > 2 && d < 45 && cost < score && (!clear || clear(p, q))) {
        score = cost;
        top = q;
      }
    }
    return top;
  }
  return {
    ping: (x, z) => evidence({ x, z }),
    fought: (sight) => evidence(sight, sight.id, true),
    sighting,
    forget,
    best,
    // Bias the next push away from our previous firing lane. These are
    // ordinary route costs, so even a sole defender can still reach a point.
    lanes(p) {
      const q = best(p, true);
      if (!q?.fought || history.time - q.time > memory - 2) return [];
      const result = [];
      for (const d of [6, 11, 16, 21])
        result.push({
          x: q.x - d * Math.sin(q.bearing),
          z: q.z - d * Math.cos(q.bearing),
          weight: 40 - d,
        });
      return result;
    },
    matches(sight) {
      return posts.some(
        (q) =>
          history.time >= q.ready &&
          history.time - q.time < memory &&
          near(q, sight),
      );
    },
    active(q) {
      return posts.includes(q) && history.time - q.time <= memory;
    },
    cleared(q) {
      const i = posts.indexOf(q);
      if (i >= 0) posts.splice(i, 1);
    },
  };
}
