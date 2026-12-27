// The canvas, HUD and pointer input share one coordinate system. If the
// browser keeps a portrait viewport (e.g. iPhone with rotation lock), CSS
// turns the game clockwise. Undo that turn for input and measured DOM boxes.
export const viewport = { width: 0, height: 0, turned: false };

export function sizeViewport(phone, width, height) {
  const turned = phone && height >= width;
  viewport.turned = turned;
  viewport.width = turned ? height : width;
  viewport.height = turned ? width : height;
}

export function gamePoint({ clientX, clientY }) {
  return viewport.turned
    ? { x: clientY, y: viewport.height - clientX }
    : { x: clientX, y: clientY };
}

export function gameBounds(element) {
  const box = element.getBoundingClientRect();
  if (!viewport.turned) return box;
  return {
    left: box.top, right: box.bottom,
    top: viewport.height - box.right, bottom: viewport.height - box.left,
    width: box.height, height: box.width,
  };
}
