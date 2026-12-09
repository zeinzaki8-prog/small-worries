uniform sampler2D uCloudMap;
uniform vec4 uCloudChannel; // which channel holds cloud density
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform float uFade; // 0..1, faded in during the climb from the cloud deck

varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vPosW);

  float a = dot(texture2D(uCloudMap, vUv), uCloudChannel);
  a = smoothstep(0.08, 0.9, a);

  float sunGeo = dot(N, L);
  float lit = smoothstep(-0.1, 0.35, sunGeo);
  // Warm the cloud tops right at the terminator (sunrise/sunset light)
  float e = (sunGeo - 0.05) / 0.12;
  float edge = exp(-e * e); // x*x, not pow(): negative bases give NaN
  vec3 col = mix(vec3(0.012, 0.016, 0.035), vec3(1.0), lit) * uSunIntensity;
  col = mix(col, vec3(1.0, 0.55, 0.3) * uSunIntensity, edge * 0.15);

  // Clouds thin out toward the limb so the atmosphere rim stays clean
  float facing = max(dot(N, V), 0.0);
  a *= smoothstep(0.0, 0.35, facing);

  // Safety net: a single NaN/Inf pixel gets blown up by bloom into a huge black box.
  col = (any(isnan(col)) || any(isinf(col))) ? vec3(0.0) : clamp(col, 0.0, 32.0);
  a = clamp(a, 0.0, 1.0);
  gl_FragColor = vec4(col, a * 0.92 * uFade);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
