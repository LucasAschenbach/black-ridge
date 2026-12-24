// Local elimination, hardpoint and team deathmatch use different finish conditions.
export function finalStretch(seconds, game, remaining, limit) {
  if (!game) return remaining <= 2 || (limit > 0 && limit - seconds <= 30);
  const margin = game.tdm || game.mode === "ffa"
    ? Math.max(1, Math.floor(game.limit * 0.15))
    : Math.min(15, game.limit * 0.2);
  return (
    game.duration - seconds <= 30 ||
    Math.max(...game.scores) >= game.limit - margin
  );
}
