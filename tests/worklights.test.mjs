import test from "node:test";
import assert from "node:assert/strict";
import {
  BoxGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
  ShaderLib,
  Texture,
  Vector3,
  Vector4,
} from "three";
import { applyLighting } from "../src/render/irradiance.js";
import { finishOperatorSurface } from "../src/characters/operator-surface.js";
import { broadSun, filterSun } from "../src/render/sun-filter.js";
import { readFileSync } from "node:fs";
import {
  circuit,
  tubeGlass,
  lightHands,
  installWorklights,
  setFreightPower,
} from "../src/render/worklights.js";

const response = readFileSync("public/ridge/freight-light.bin");
test("room lighting and muzzle flashes reach packed operator materials before cavity AO", () => {
  for (const name of ["operator", "Skin", "Eyes", "Balaclava"]) {
    for (const packed of [true, false]) {
      const m = new MeshStandardMaterial({ name });
      const mesh = new Mesh(new BoxGeometry(), m);
      m.roughnessMap = m.metalnessMap = new Texture();
      m.aoMap = packed ? m.roughnessMap : new Texture();
      finishOperatorSurface(mesh, { value: new Vector4() });
      applyLighting(mesh);
      const shader = {
        vertexShader: ShaderLib.standard.vertexShader,
        fragmentShader: ShaderLib.standard.fragmentShader,
        uniforms: {},
      };
      m.onBeforeCompile(shader);
      const text = shader.fragmentShader;
      assert.match(text, /#define BR_OPERATOR/);
      const start = text.indexOf("#include <lights_fragment_end>");
      const room = text.indexOf("hallIrradiance(p,N,bank)");
      const flash = text.indexOf("flashLight(flashA,lightPosition");
      const cavity = text.indexOf(
        packed ? "surfaceORM.r" : "#include <aomap_fragment>",
      );
      assert.ok(
        start >= 0 && start < room && room < flash && flash < cavity,
        name,
      );
      assert.equal(text.match(/texture2D\(roughnessMap/g)?.length, 1);
      assert.equal(text.match(/flashLight\(flashA/g)?.length, 1);
      assert.equal(text.includes("#include <aomap_fragment>"), !packed);
    }
  }
});
test("the sun filter replaces only the directional light lookup in Three's standard shader", () => {
  const shader = {
    uniforms: {},
    fragmentShader: ShaderLib.standard.fragmentShader,
  };
  filterSun(shader);
  assert.equal(shader.uniforms.broadSun, broadSun);
  assert.ok(shader.fragmentShader.includes("float stationSun("));
  assert.ok(
    shader.fragmentShader.includes("stationSun( directionalShadowMap[ i ]"),
  );
  assert.ok(
    !shader.fragmentShader.includes("getShadow( directionalShadowMap[ i ]"),
  );
  assert.ok(shader.fragmentShader.includes("getShadow( spotShadowMap[ i ]"));
  assert.ok(
    shader.fragmentShader.includes("getPointShadow( pointShadowMap[ i ]"),
  );
  assert.ok(shader.fragmentShader.includes("#define stationSun getShadow"));
});

test("worklight transfer occupies only spare chart pixels and includes shadowing", () => {
  const data = new Uint8Array(544 * 768 * 4).fill(91);
  assert.throws(() => installWorklights(response.subarray(1), data));
  installWorklights(response, data);
  assert.equal(circuit.value.x, 1);
  for (let y = 0; y < 768; y++)
    for (let x = 0; x < 544; x++) {
      const offset = 4 * (y * 544 + x);
      if (x >= 320 && x < 520 && y < 320) {
        const slice = Math.floor(y / 40) * 5 + Math.floor((x - 320) / 40);
        const source = 4 * (((x - 320) % 40) + 40 * ((y % 40) + 40 * slice));
        for (let j = 0; j < 4; j++)
          assert.equal(data[offset + j], response[source + j]);
      } else if (
        data[offset] !== 91 ||
        data[offset + 1] !== 91 ||
        data[offset + 2] !== 91 ||
        data[offset + 3] !== 91
      )
        assert.fail("chart overlap");
    }
  function probe(x, y, z) {
    const p =
      Math.floor((x + 19.6) / 0.33) +
      40 * (Math.floor((z + 4.2) / 0.36) + 40 * Math.floor(y * 4));
    return Array.from(response.subarray(p * 4, p * 4 + 3));
  }
  assert.deepEqual(probe(-11.7, 1, 2.93), [255, 255, 255]);
  assert.deepEqual(probe(-18.85, 1.3, 1.75), [0, 0, 0]);
  assert.deepEqual(probe(-11.7, 4.2, 3), [0, 0, 0]);
});

test("dimmer affects the diffuser, direct weapon light and the floor return together with no stale samples", () => {
  installWorklights(response, new Uint8Array(544 * 768 * 4));
  const eye = new Vector3(-11.7, 1.5, 2.93);
  function measure(level, bounce = 1) {
    const up = new Color(0),
      down = new Color(0);
    setFreightPower(level, bounce);
    lightHands(eye, up, down);
    return { up, down, glass: tubeGlass.r };
  }
  const both = measure(1),
    direct = measure(1, 0),
    off = measure(0),
    half = measure(0.5);
  assert.equal(direct.down.b, 0);
  assert.ok(direct.up.b > direct.up.r);
  assert.ok(both.down.b > 0 && both.down.b > both.down.r);
  assert.equal(both.down.b, 2 * half.down.b);
  assert.equal(both.up.r, 2 * half.up.r);
  assert.equal(off.down.b, 0);
  assert.equal(off.up.g, 0);
  assert.ok(off.glass < 0.04 && both.glass === 1);
  assert.deepEqual(both, measure(1));
});
