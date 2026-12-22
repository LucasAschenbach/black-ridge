// Re-render translucent inventory thumbnails from the same meshes as the
// first-person weapon. Run with node tools/part-sheet.mjs.
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

async function studio(
  T,
  GLTFLoader,
  MeshoptDecoder,
  RoomEnvironment,
  partModel,
) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(624, 396);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 8);
  scene.environment = new T.PMREMGenerator(renderer).fromScene(
    new RoomEnvironment(),
  ).texture;
  scene.environmentIntensity = 1.28;
  const key = new T.DirectionalLight(0xffefd7, 4.4);
  key.position.set(-2, 3, -1);
  const fill = new T.DirectionalLight(0xbadfff, 4.5);
  fill.position.set(1, 2, -1);
  scene.add(key, fill, new T.HemisphereLight(0xfffaff, 0x94897b, 1.3));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: optics } = await loader.loadAsync("/view/optics.glb");
  const parts = {
    holo: optics.getObjectByName("HoloOptic"),
    scope: optics.getObjectByName("SniperOptic"),
  };
  for (const id of [
    "brake",
    "bore",
    "weight",
    "stop",
    "ballast",
    "laser",
    "reflex",
    "prism",
    "wide",
    "extender",
  ])
    parts[id] = partModel(id);
  const downsample = document.createElement("canvas");
  downsample.width = 208;
  downsample.height = 132;
  const ctx = downsample.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const result = {};
  await new Promise((resolve) => {
    T.DefaultLoadingManager.onLoad = resolve;
    new T.TextureLoader().load("/view/alloy.webp");
  });
  for (const [name, mesh] of Object.entries(parts)) {
    scene.add(mesh);
    mesh.rotation.set(0.28, 1.07, -0.15, "ZYX");
    const box = new T.Box3().setFromObject(mesh, true);
    const centre = box.getCenter(new T.Vector3()),
      size = box.getSize(new T.Vector3());
    const half = 0.55 * Math.max(size.y, (size.x * 396) / 624);
    camera.top = half;
    camera.bottom = -half;
    camera.left = (-half * 624) / 396;
    camera.right = -camera.left;
    camera.position.copy(centre);
    camera.position.z += 2;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    ctx.clearRect(0, 0, 208, 132);
    ctx.drawImage(renderer.domElement, 0, 0, 208, 132);
    result[name] = downsample.toDataURL("image/webp", 0.96).split(",")[1];
    mesh.removeFromParent();
  }
  return result;
}
const id = "/field-studio.js";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5262, hmr: false, watch: null },
  plugins: [
    {
      name: "parts",
      resolveId(s) {
        if (s === id) return id;
      },
      load(s) {
        if (s === id)
          return `
    import * as T from "three";
    import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
    import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
    import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
    import { partModel } from "/src/weapons/field-parts.js";
    export const result=(${studio.toString()})(T,GLTFLoader,MeshoptDecoder,RoomEnvironment,partModel);
  `;
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(-300));
  });
  await page.route(
    (u) => u.pathname === "/",
    (r) => r.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await page.goto(server.resolvedUrls.local[0]);
  const result = await page.evaluate(
    async (path) => (await import(path)).result,
    id,
  );
  mkdirSync("public/view/parts", { recursive: true });
  const requested = process.argv.slice(2);
  const entries = Object.entries(result).filter(
    ([name]) => !requested.length || requested.includes(name),
  );
  for (const [name, data] of entries)
    writeFileSync(
      "public/view/parts/" + name + ".webp",
      Buffer.from(data, "base64"),
    );
  console.log(entries.length + " parts");
} finally {
  await browser.close();
  await server.close();
}
