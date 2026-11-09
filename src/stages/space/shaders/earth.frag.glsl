uniform sampler2D uDayMap;
uniform sampler2D uNightMap;
uniform sampler2D uNormalMap;
uniform sampler2D uSpecularMap;
uniform sampler2D uCloudMap;
uniform vec4 uCloudChannel; // which channel holds cloud density

uniform vec3 uSunDir;          // world space, toward the sun
uniform float uSunIntensity;
uniform float uNightIntensity; // city lights
uniform float uNormalStrength;
uniform float uCloudUvOffset;  // how far the cloud shell has slid past the ground, in u
uniform vec3 uAtmosphereColor;
uniform vec3 uTwilightColor;

varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vTangentW;
varying vec3 vPosW;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 L = normalize(uSunDir);

  // --- Normal map (tangent space -> world) ---------------------------------
  vec3 T = vTangentW;
  float tLen = length(T);
  T = tLen > 1e-4 ? T / tLen : vec3(1.0, 0.0, 0.0);
  vec3 B = cross(N, T);
  vec3 nTex = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
  nTex.xy *= uNormalStrength;
  vec3 Nd = normalize(T * nTex.x + B * nTex.y + N * nTex.z);

  // --- Sun terms -----------------------------------------------------------
  float sunGeo = dot(N, L);                       // smooth sphere, drives the terminator
  float dayMask = smoothstep(-0.12, 0.22, sunGeo); // soft day/night blend
  float diffuse = max(dot(Nd, L), 0.0);

  // --- Clouds: shadows on the ground and dimming of city lights -------------
  float cloud = dot(texture2D(uCloudMap, vec2(vUv.x - uCloudUvOffset, vUv.y)), uCloudChannel);

  // --- Day side ------------------------------------------------------------
  vec3 day = texture2D(uDayMap, vUv).rgb;
  day *= 1.0 - cloud * 0.45;
  vec3 color = day * diffuse * uSunIntensity;

  // Ocean glint: specular map is white over water
  float ocean = texture2D(uSpecularMap, vUv).r;
  vec3 H = normalize(L + V);
  float spec = pow(clamp(dot(N, H), 0.0, 1.0), 60.0) * ocean * (1.0 - cloud);
  color += vec3(1.0, 0.92, 0.8) * spec * 0.9 * dayMask;

  // --- Night side: city lights ----------------------------------------------
  // This night map tints land/ocean blue but cities are neutral white, so the RED channel
  // isolates the cities (linear red: ocean ~0.0003, desert ~0.005, Paris/Cairo ~0.1).
  float glow = texture2D(uNightMap, vUv).r;
  float city = smoothstep(0.006, 0.09, glow);
  vec3 lights = vec3(1.0, 0.72, 0.38) * pow(city, 1.5) * 1.5; // warm sodium tint
  color += lights * uNightIntensity * (1.0 - dayMask) * (1.0 - cloud * 0.75);

  // --- Twilight band along the terminator -----------------------------------
  // x*x, never pow(x, 2.0): pow() of a negative base is undefined in GLSL and returns NaN
  // on some GPUs, which bloom then smears into flickering black boxes.
  float tw = (sunGeo - 0.02) / 0.07;
  float twilight = exp(-tw * tw);
  color += uTwilightColor * twilight * 0.05 * (1.0 - cloud * 0.5);

  // --- Atmospheric haze toward the limb, only where sunlit ------------------
  // clamp, not max: dot(N, V) can round to just over 1.0 facing the camera -> pow(negative) = NaN
  float fresnel = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 2.5);
  float hazeLight = smoothstep(-0.25, 0.4, sunGeo);
  color = mix(color, uAtmosphereColor * uSunIntensity * 0.6, fresnel * hazeLight * 0.35);

  // Safety net: a single NaN/Inf pixel gets blown up by bloom into a huge black box.
  color = (any(isnan(color)) || any(isinf(color))) ? vec3(0.0) : clamp(color, 0.0, 32.0);
  gl_FragColor = vec4(color, 1.0);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
