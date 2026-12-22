// Short-range diffuse visibility on the fitted, unposed character, in metres.
// Input: triangle count, point count (uint32), triangle corners, sample positions
// and normals (packed float3). Output: one visibility byte per sample.
#include "../scene-rays.h"
#include <cstdint>

V read_vector() {
  float p[3];
  if (fread(p, sizeof(float), 3, stdin) != 3) exit(1);
  return V{p[0], p[1], p[2]};
}

int main() {
  uint32_t counts[2];
  if (fread(counts, sizeof(uint32_t), 2, stdin) != 2) return 1;
  for (uint32_t i = 0; i < counts[0]; ++i) {
    V a = read_vector(), b = read_vector(), c = read_vector();
    triangles.push_back({a, b-a, c-a, {}, {}, (a+b+c)/3.f});
  }
  build(0, triangles.size());
  for (uint32_t i = 0; i < counts[1]; ++i) {
    V p = read_vector(), n = read_vector();
    V axis = fabs(n.y) < .8f ? V{0,1,0} : V{1,0,0};
    V x = unit(cross(n, axis)), y = cross(n, x);
    float occlusion = 0;
    constexpr int samples = 48;
    constexpr float radius = .085f;
    for (int j = 0; j < samples; ++j) {
      float r = sqrtf((j+.5f)/samples), a = j*2.39996323f;
      V d = x*(r*cosf(a)) + y*(r*sinf(a)) + n*sqrtf(1-r*r);
      Ray ray(p+.001f*n, d);
      ray.t = radius;
      if (ray.trace()) occlusion += 1-ray.t/radius;
    }
    uint8_t visibility = lroundf(255*(1-occlusion/samples));
    if (fwrite(&visibility, 1, 1, stdout) != 1) return 1;
  }
}
