import assert from "node:assert/strict";

// Coordinates in the game's landscape layout. A locked portrait display
// needs the same gesture turned clockwise along with the canvas.
export function phonePoint(page, x, y, id = 1) {
  const { width, height } = page.viewportSize();
  return width > height ? { x, y, id } : { x: width - y, y: x, id };
}

export async function assertFixedZoom(page, x, y, label) {
  const session = await page.context().newCDPSession(page);
  const point = (dx, id) => phonePoint(page, x + dx, y, id);
  try {
    for (const spread of [18, 30, 45, 70, 108]) {
      await session.send("Input.dispatchTouchEvent", {
        type: spread === 18 ? "touchStart" : "touchMove",
        touchPoints: [point(-spread, 1), point(spread, 2)],
      });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const position = point(0);
    await page.touchscreen.tap(position.x, position.y);
    await page.touchscreen.tap(position.x, position.y);
    await page.waitForTimeout(330);
    const result = await page.evaluate(() => {
      const { scale, offsetLeft, offsetTop } = visualViewport;
      const canceled = (event) => !window.dispatchEvent(event);
      return [
        scale, offsetLeft, offsetTop,
        canceled(new WheelEvent("wheel", { ctrlKey: true, deltaY: 10, cancelable: true })),
        canceled(new KeyboardEvent("keydown", { metaKey: true, key: "+", cancelable: true })),
        canceled(new KeyboardEvent("keydown", { ctrlKey: true, key: "-", cancelable: true })),
        ...["gesturestart", "gesturechange", "gestureend"].map((type) =>
          canceled(new Event(type, { cancelable: true }))),
      ];
    });
    assert.deepEqual(result, [1, 0, 0, true, true, true, true, true, true], label);
  } finally {
    await session.detach();
  }
}
