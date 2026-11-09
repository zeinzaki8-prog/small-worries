// Outer atmosphere glow. Rendered on the BACK faces of a shell around the Earth, additively.
// For each pixel we find how close the view ray passes to the planet's centre (its "altitude")
// and how much air it crosses; thin air high up glows deep blue, dense air near the surface
// glows bright cyan-white. Only the sunlit side scatters light.
uniform vec3 uSunDir;
uniform vec3 uCenter;        // planet centre, world space
uniform float uPlanetRadius; // world units
uniform float uShellRadius;  // world units (outer edge of the glow)
uniform vec3 uColorLow;      // near the surface
uniform vec3 uColorHigh;     // top of the atmosphere
uniform vec3 uTwilightColor;
uniform float uIntensity;
uniform float uScaleHeight;  // 0..1 of the shell thickness; smaller = thinner, tighter glow

varying vec3 vPosW;

void main() {
  vec3 L = normalize(uSunDir);
  vec3 D = normalize(vPosW - cameraPosition);

  // Closest approach of the view ray to the planet centre
  vec3 toCenter = uCenter - cameraPosition;
  float t = dot(toCenter, D);
  vec3 closest = cameraPosition + D * t;
  vec3 up = closest - uCenter;
  float h = length(up);
  up /= max(h, 1e-5);

  float altitude = clamp((h - uPlanetRadius) / (uShellRadius - uPlanetRadius), 0.0, 1.0);

  // Density falls off exponentially with altitude; fade to exactly 0 at the shell edge
  float density = exp(-altitude / uScaleHeight) * (1.0 - smoothstep(0.7, 1.0, altitude));

  // Sunlight on that part of the limb, with a little wrap past the terminator
  float sun = dot(up, L);
  float lit = smoothstep(-0.2, 0.45, sun);

  // Forward scattering: limb is brighter when the sun is behind the planet
  float forward = pow(clamp(dot(D, L), 0.0, 1.0), 6.0);

  // Thin warm band right at sunset, low in the atmosphere only
  float tw = (sun + 0.02) / 0.12;
  float twilight = exp(-tw * tw) * (1.0 - altitude);

  vec3 col = mix(uColorHigh, uColorLow, exp(-altitude / (uScaleHeight * 0.5)));
  col *= lit * (1.0 + forward * 3.0);
  col += uTwilightColor * twilight * 0.18;

  col *= density * uIntensity;
  // Safety net: a single NaN/Inf pixel gets blown up by bloom into a huge black box.
  col = (any(isnan(col)) || any(isinf(col))) ? vec3(0.0) : clamp(col, 0.0, 32.0);
  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
