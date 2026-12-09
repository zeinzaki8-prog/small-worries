import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

/*
 * The cloud deck you climb through on the way to orbit.
 *
 * A real layer of cloud, 900 to 2,300 m up, wrapped round the curved Earth (so it is the
 * same layer seen from the roof, from inside it, from just above it, and from 300 km up),
 * raymarched as a full-screen pass between the scene and the bloom:
 *
 *   shape     64³ Perlin-Worley noise carved by a warped, multi-scale "weather" map that is
 *             placed at random each visit: overcast here, broken there, streets along the
 *             wind; the heaps drift with the wind and boil slowly upward
 *   light     the Moon from above (three short shadow taps, a silver lining when you look
 *             toward it), the city's orange glow on the underside, dark-blue sky light
 *   air       distant cloud fades into haze; inside the layer, everything past 30 km is
 *             simply cloud, which is what makes the whiteout
 *
 * Cost control: it renders at reduced resolution into its own target and is upscaled,
 * the step count follows the quality tier, rays stop once the cloud is opaque, and the
 * whole pass is switched off (zero cost) outside the part of the journey that needs it.
 *
 * Coordinates: "local" metres, the rooftop scene's own frame (x east, y up, z south, the
 * ground at y = 0, Earth's centre 6,371 km below). The space stage hands in its camera
 * converted into the same frame, so the deck is continuous across the stage swap.
 */

const march = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform vec3 uCamPos;
  uniform mat3 uCamToLocal;
  uniform mat4 uInvProj;
  uniform vec3 uLightDir;
  uniform vec3 uMoonColor;
  uniform vec3 uSkyColor;
  uniform vec3 uCityColor;
  uniform vec3 uHazeColor;
  uniform float uTime;
  uniform float uSteps;
  uniform float uCoverage;
  uniform float uDetail;
  uniform float uHazeDist;
  uniform float uFade;
  uniform float uPixelAngle; // radians per pixel of the march target: picks the noise's mip level
  uniform float uSkyGlow;
  uniform float uLodBias; // extra blur from high up, where a pixel spans many cloud cells
  uniform vec2 uSeed; // this visit's place in the weather (metres): the sky differs every time
  uniform vec2 uWind; // wind at cloud height, m/s (its direction is also new each visit)
  uniform float uForce; // 1 while the camera is low: the layer is solid right over the climb
  uniform float uGround; // 0..1: draw the night ground under the deck (the globe's 4K map is mush this low)
  varying vec2 vUv;

  #define PLANET 6371000.0
  #define BASE 900.0
  #define TOP 2300.0
  #define SIGMA 0.02 // extinction per metre at full density: a few hundred metres of visibility inside
  #define SHADOW 2.9 // how dark the cloud's own shadow gets (independent of SIGMA)
  #define PI 3.14159265

  const vec3 CENTRE = vec3(0.0, -PLANET, 0.0);

  // Ray against a sphere round Earth's centre. (L - r)(L + r) instead of L² - r²: the two
  // big squares would cancel and lose the metres in float32.
  vec2 sphere(vec3 ro, vec3 rd, float r) {
    vec3 oc = ro - CENTRE;
    float b = dot(oc, rd);
    float L = length(oc);
    float c = (L - r) * (L + r);
    float h = b * b - c;
    if (h < 0.0) return vec2(-1.0);
    h = sqrt(h);
    return vec2(-b - h, -b + h);
  }

  float remap(float v, float a, float b, float c, float d) {
    return c + (v - a) / max(b - a, 1e-4) * (d - c);
  }

  const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
  float footprint = 0.0; // metres of cloud one pixel covers at the current sample
  float mip(float texelMetres) { return max(0.0, log2(max(footprint, 1e-3) / texelMetres) + uLodBias); }

  // The weather: where cloud can form. Several scales, each pushed around by a larger one
  // (domain warping, so no shape repeats), a slow "regime" map that leaves whole regions dry
  // or overcast, and a middle scale stretched along the wind: cumulus lining up in streets.
  // The far edge of the system wanders with direction (1,300-2,700 km out): never a circle.
  float regime = 0.5; // set by coverage(), read by shapeAt(): bigger cells in moist regions
  vec2 bend = vec2(0.0); // set by coverage(): a slow offset that bends the shape noise's lattice
  float coverage(vec2 xz) {
    vec2 w = xz + uSeed - uWind * uTime;
    vec2 warp = vec2(textureLod(uNoise, vec3(w / 260000.0, 0.13), mip(4000.0)).r,
                     textureLod(uNoise, vec3(w / 260000.0 + 0.5, 0.57), mip(4000.0)).g) - 0.5;
    vec2 ww = w + warp * 38000.0;
    regime = textureLod(uNoise, vec3(ww / 520000.0, 0.83), mip(8000.0)).r;
    float big = textureLod(uNoise, vec3(ww / 85000.0, 0.31), mip(1300.0)).g;
    vec2 wd = normalize(uWind + vec2(1e-4));
    vec2 along = vec2(dot(ww, wd), dot(ww, vec2(-wd.y, wd.x)));
    float streets = textureLod(uNoise, vec3(along / vec2(34000.0, 16000.0), 0.68), mip(250.0)).r;
    float cells = textureLod(uNoise, vec3(TURN * ww / 28000.0, 0.21), mip(440.0)).g; // cloud clumps
    bend = (vec2(cells, big) - 0.5) * 4200.0; // tens of km across: rows of the 4.8 km tile never line up
    float cov = uCoverage + (regime - 0.59) * 2.0 + (big - 0.5) * 0.85 + (cells - 0.5) * 0.55 + (streets - 0.5) * 0.3;
    float edge = mix(1.3e6, 2.7e6, textureLod(uNoise, vec3(ww / 1.6e6, 0.44), mip(25000.0)).g);
    float region = 1.0 - smoothstep(edge * 0.65, edge, length(xz + warp * 400000.0));
    return clamp(cov, 0.0, 1.0) * region;
  }

  // Mip level from how much ground one pixel covers at this distance (derivatives are
  // meaningless inside a raymarch loop, so it's chosen by hand). 75 m = one texel at 4.8 km.
  float shapeAt(vec3 q, bool full) {
    float lod = mip(75.0);
    q.xz += bend;
    float s = textureLod(uNoise, q / 4800.0, lod).r;
    if (!full) return s;
    vec3 q2 = vec3(TURN * q.xz, q.y).xzy;
    float big = textureLod(uNoise, q2 / 11300.0 + 0.37, max(0.0, lod - 1.24)).r;
    return mix(s, big, mix(0.25, 0.6, regime)); // dry regions: small cells; moist: big heaps
  }

  float density(vec3 p, float cov, bool detail) {
    float h = (length(p - CENTRE) - PLANET - BASE) / (TOP - BASE);
    if (h <= 0.0 || h >= 1.0) return 0.0;
    // Over the climb the layer's core is solid (so the swap is always inside cloud), while
    // its base stays ragged: broken scud and wisps you pass through on the way in
    // (only while the camera is low: from high up there is no solid disc to give it away)
    // (its outline warped by the weather, so it never shows as a round patch)
    float ragged = length(p.xz + bend * 2.5) * (0.75 + bend.y / 8400.0 + 0.25);
    float overRoof = (1.0 - smoothstep(5000.0, 16000.0, ragged)) * uForce;
    cov = max(cov, overRoof * (0.58 + 0.38 * smoothstep(0.05, 0.4, h))); // ragged → solid
    if (cov <= 0.0) return 0.0;
    // flat-ish base, tops that round off (higher where the cloud is thicker)
    // a ragged base that thickens over the first ~300 m, tops that round off
    float profile = smoothstep(0.0, 0.22, h) * (1.0 - smoothstep(0.35 + 0.45 * cov, 1.0, h));
    // carried by the wind, and boiling: the noise drifts down through the layer, so the
    // heaps rise and change shape as you watch
    vec3 wind = vec3(-uWind.x, -5.0, -uWind.y) * uTime;
    float shape = shapeAt(p + wind, detail);
    // From far away the shapes blur toward their average, which would make every cloud edge
    // a hard line: widen the threshold with the blur, so distant cloud thins out at its fringes
    float soft = 0.04 + 0.3 * clamp(uLodBias / 2.2, 0.0, 1.0);
    float d = remap(shape * profile, 1.0 - cov + soft * 0.35, 1.0, 0.0, 1.0) * smoothstep(0.0, soft + 0.02, cov);
    if (d <= 0.0) return 0.0;
    if (detail && uDetail > 0.01) {
      float n = textureLod(uNoise, (p + wind * 1.5 + vec3(uTime * 4.0, -uTime * 7.0, 0.0)) / 620.0, mip(9.7)).g; // torn edges churn faster
      // wispy and torn at the base, cauliflower at the top
      float erode = mix(n, 1.0 - n, clamp(h * 3.0, 0.0, 1.0));
      d = remap(d, erode * 0.25 * uDetail, 1.0, 0.0, 1.0);
    }
    return clamp(d * 1.6, 0.0, 1.0);
  }

  float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  // The ground at night, seen through gaps in the deck from a few km to ~150 km up: Greater
  // Cairo's sodium-lit street grid thinning out over ~40 km, scattered towns beyond, the Nile
  // a dark ribbon through the middle. Near the eye it is a grid of lights; once a pixel spans
  // whole blocks it is their average glow, so it never shimmers.
  vec3 nightGround(vec2 xz, float pixelMetres) {
    float r = length(xz);
    footprint = pixelMetres;
    float towns = smoothstep(0.6, 0.78, textureLod(uNoise, vec3((xz + uSeed * 0.05) / 60000.0, 0.91), mip(940.0)).r);
    float urban = exp(-r / 15000.0) + 0.35 * towns * exp(-r / 500000.0);
    float nile = smoothstep(120.0, 380.0, abs(xz.x + 340.0 + 900.0 * sin(xz.y / 21000.0)));
    // each district has its own street grid: its own angle and block size, like Cairo's
    vec2 district = floor(xz / 2600.0);
    float ang = hash12(district) * 1.57;
    vec2 q = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * xz / mix(90.0, 190.0, hash12(district + 7.3));
    vec2 f = abs(fract(q) - 0.5);
    float line = smoothstep(0.42, 0.5, max(f.x, f.y));
    float lamps = 0.3 + 0.7 * smoothstep(0.25, 0.5, abs(fract((q.x + q.y) * 3.0) - 0.5)); // lamps, not tubes
    float block = hash12(floor(q));
    float street = line * lamps * (0.4 + 0.6 * block) + step(0.9, block) * 0.3; // + the odd floodlit block
    // dark patches: parks, cemeteries, the edge of the desert
    float unlit = smoothstep(0.3, 0.6, textureLod(uNoise, vec3(xz / 9000.0, 0.47), mip(140.0)).g);
    float lights = mix(street, 0.2, smoothstep(25.0, 140.0, pixelMetres)) * unlit;
    return vec3(0.0025, 0.0022, 0.003) + vec3(1.0, 0.52, 0.2) * lights * urban * nile * 0.8;
  }

  float hg(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5); // × 4π: isotropic = 1
  }

  // Above the deck at night: a thin band of deep-blue airglow hugging the horizon, warmed a
  // little toward the city. Added on top of the stars (alpha 0); fades as you climb.
  vec3 airglow(vec3 rd, vec3 ro) {
    if (uSkyGlow <= 0.0) return vec3(0.0);
    vec3 up = normalize(ro - CENTRE);
    float camH = length(ro - CENTRE) - PLANET;
    float dip = acos(clamp(PLANET / (PLANET + camH), 0.0, 1.0)); // the horizon sinks as you rise
    float e = asin(clamp(dot(rd, up), -1.0, 1.0)) + dip;
    float band = exp(-max(e, 0.0) / 0.045) * step(-0.002, e);
    float warm = exp(-max(e, 0.0) / 0.012);
    return (vec3(0.018, 0.03, 0.075) * band + vec3(0.05, 0.028, 0.012) * warm) * uSkyGlow;
  }

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 v = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(uCamToLocal * (v.xyz / v.w));
    vec3 ro = uCamPos;
    float camH = length(ro - CENTRE) - PLANET;

    vec2 top = sphere(ro, rd, PLANET + TOP);
    vec2 bot = sphere(ro, rd, PLANET + BASE);
    float t0 = 0.0;
    float t1 = 0.0;
    bool inside = false;
    if (camH < BASE) {
      vec2 gnd = sphere(ro, rd, PLANET);
      if (gnd.x > 0.0) { gl_FragColor = vec4(0.0); return; } // looking at the ground
      t0 = bot.y;
      t1 = top.y;
    } else if (camH < TOP) {
      inside = true;
      t1 = bot.x > 0.0 ? bot.x : top.y;
    } else {
      if (top.x < 0.0) { gl_FragColor = vec4(airglow(rd, ro), 0.0); return; }
      t0 = top.x;
      t1 = bot.x > 0.0 ? bot.x : top.y;
    }
    if (!(t1 > t0)) { gl_FragColor = vec4(0.0); return; }
    // where this ray meets the ground, if it does (only drawn above the deck, in the space scene)
    float groundAt = uGround > 0.0 && camH >= TOP ? sphere(ro, rd, PLANET).x : -1.0;

    float maxLen = inside ? 30000.0 : 240000.0;
    float len = min(t1 - t0, maxLen);
    int steps = int(uSteps);
    // interleaved gradient noise: breaks the step pattern into a fine dither
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    float cosA = dot(rd, uLightDir);
    float phase = mix(hg(cosA, 0.62), hg(cosA, -0.22), 0.3);
    float T = 1.0;
    vec3 col = vec3(0.0);
    float invN = 1.0 / float(steps);
    for (int i = 0; i < 64; i++) {
      if (i >= steps) break;
      float a = (float(i) + jitter) * invN;
      float tt = t0 + len * a * a; // samples crowd near the eye, where detail is
      float ds = len * (2.0 * a + invN) * invN;
      vec3 p = ro + rd * tt;
      footprint = tt * uPixelAngle;
      float cov = coverage(p.xz);
      float d = density(p, cov, tt < 14000.0);
      if (d < 0.003) continue;
      // shadow: three taps toward the Moon
      float ld = density(p + uLightDir * 110.0, cov, false)
               + density(p + uLightDir * 360.0, cov, false)
               + density(p + uLightDir * 850.0, cov, false) * 1.6;
      float lightT = exp(-ld * SHADOW);
      float powder = 1.0 - exp(-d * 4.4); // dark edges facing away (Beer-powder)
      float h = clamp((length(p - CENTRE) - PLANET - BASE) / (TOP - BASE), 0.0, 1.0);
      vec3 moon = uMoonColor * lightT * phase * mix(0.6, 1.0, powder);
      float city = exp(-length(p.xz) / 24000.0) * (1.0 - h) * (1.0 - h);
      vec3 S = moon + uSkyColor * (0.35 + 0.65 * h) + uCityColor * city;
      float stepT = exp(-d * SIGMA * ds);
      vec3 inScatter = S * (1.0 - stepT);
      inScatter = mix(inScatter, uHazeColor * (1.0 - stepT), 1.0 - exp(-tt / uHazeDist));
      col += T * inScatter;
      T *= stepT;
      if (T < 0.015) break;
    }
    if (inside && t1 - t0 > maxLen) {
      // past 30 km inside the layer there is only cloud
      float city = exp(-length(ro.xz) / 24000.0);
      col += T * (uSkyColor * 0.7 + uCityColor * city * 0.45 + uMoonColor * 0.12);
      T = 0.0;
    }
    float alpha = (1.0 - T) * uFade;
    col *= uFade;
    if (groundAt > 0.0 && T > 0.0) {
      vec3 g = ro + rd * groundAt;
      vec3 ground = nightGround(g.xz, groundAt * uPixelAngle);
      ground = mix(ground, uHazeColor * 0.25, 1.0 - exp(-groundAt / (uHazeDist * 1.5)));
      float rest = 1.0 - alpha; // what the cloud leaves uncovered
      col += rest * ground * uGround;
      alpha += rest * uGround; // opaque: the blurry globe beneath never shows
    }
    col = (any(isnan(col)) || any(isinf(col))) ? vec3(0.0) : clamp(col, 0.0, 16.0); // NaN + bloom = black boxes
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`

const composite = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tClouds;
  uniform float uHasClouds;
  uniform float uWhiteout;
  uniform vec3 uWhiteoutColor;
  varying vec2 vUv;
  void main() {
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    if (uHasClouds > 0.5) {
      vec4 c = texture2D(tClouds, vUv);
      col = col * (1.0 - c.a) + c.rgb;
    }
    col = mix(col, uWhiteoutColor, clamp(uWhiteout, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`

const vertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

// Most pixels the raymarch may cost: about 960 × 540 whatever the screen
const MAX_MARCH_PIXELS = 960 * 540

class CloudPass extends Pass {
  constructor(marchMaterial, compositeMaterial) {
    super()
    this.needsSwap = true
    this.marchQuad = new FullScreenQuad(marchMaterial)
    this.compQuad = new FullScreenQuad(compositeMaterial)
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
    this.scale = 0.5
    this.raymarch = false // the whiteout alone needs no march
    this.size = new THREE.Vector2(1, 1)
  }

  setSize(width, height) {
    this.size.set(width, height)
    const s = Math.min(this.scale, Math.sqrt(MAX_MARCH_PIXELS / Math.max(1, width * height)))
    this.target.setSize(Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s)))
  }

  setScale(s) {
    if (s === this.scale) return
    this.scale = s
    this.setSize(this.size.x, this.size.y)
  }

  render(renderer, writeBuffer, readBuffer) {
    if (this.raymarch) {
      renderer.setRenderTarget(this.target)
      this.marchQuad.render(renderer)
    }
    const u = this.compQuad.material.uniforms
    u.tDiffuse.value = readBuffer.texture
    u.tClouds.value = this.target.texture
    u.uHasClouds.value = this.raymarch ? 1 : 0
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.compQuad.render(renderer)
  }

  dispose() {
    this.target.dispose()
    this.marchQuad.dispose()
    this.compQuad.dispose()
  }
}

/** Builds the noise in a worker; falls back to the main thread if module workers fail */
function buildNoise() {
  return new Promise((resolve, reject) => {
    let worker
    try {
      worker = new Worker(new URL('./noise.worker.js', import.meta.url), { type: 'module' })
    } catch {
      worker = null
    }
    const fallback = () =>
      import('./noise.worker.js')
        .then((m) => resolve({ size: m.N, data: m.build(7) }))
        .catch(reject)
    if (!worker) return fallback()
    worker.onmessage = (e) => {
      resolve(e.data)
      worker.terminate()
    }
    worker.onerror = () => {
      worker.terminate()
      fallback()
    }
    worker.postMessage({ seed: 7 })
  })
}

export function createClouds({ core, lightDir }) {
  const marchMaterial = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: march,
    uniforms: {
      uNoise: { value: null },
      uCamPos: { value: new THREE.Vector3() },
      uCamToLocal: { value: new THREE.Matrix3() },
      uInvProj: { value: new THREE.Matrix4() },
      uLightDir: { value: lightDir.clone().normalize() },
      uMoonColor: { value: new THREE.Color(0.5, 0.58, 0.8) },
      uSkyColor: { value: new THREE.Color(0.03, 0.034, 0.055) },
      uCityColor: { value: new THREE.Color(0.17, 0.11, 0.065) },
      uHazeColor: { value: new THREE.Color(0.08, 0.07, 0.085) },
      uTime: { value: 0 },
      uSteps: { value: 40 },
      uCoverage: { value: 0.4 },
      uDetail: { value: 1 },
      uHazeDist: { value: 30000 },
      uFade: { value: 1 },
      uSkyGlow: { value: 0 },
      uPixelAngle: { value: 0.002 },
      uLodBias: { value: 0 },
      // A new sky each visit: where in the weather we are, and which way the wind blows
      uSeed: { value: new THREE.Vector2((Math.random() - 0.5) * 6e6, (Math.random() - 0.5) * 6e6) },
      uWind: { value: new THREE.Vector2(1, 0).rotateAround(new THREE.Vector2(), Math.random() * Math.PI * 2).multiplyScalar(18 + Math.random() * 10) },
      uForce: { value: 1 },
      uGround: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  })
  const compositeMaterial = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: composite,
    uniforms: {
      tDiffuse: { value: null },
      tClouds: { value: null },
      uHasClouds: { value: 0 },
      uWhiteout: { value: 0 },
      uWhiteoutColor: { value: new THREE.Color(0.075, 0.062, 0.06) },
    },
    depthTest: false,
    depthWrite: false,
  })
  const pass = new CloudPass(marchMaterial, compositeMaterial)
  pass.enabled = false
  // Right after the scene is drawn, before bloom (so moonlit edges bloom a little)
  core.composer.insertPass(pass, 1)
  const rt = core.composer.renderTarget1
  pass.setSize(rt.width, rt.height)

  let ready = false
  const loading = buildNoise()
    .then(({ size, data }) => {
    const tex = new THREE.Data3DTexture(data, size, size, size)
    tex.format = THREE.RGFormat
    tex.type = THREE.UnsignedByteType
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping
    tex.unpackAlignment = 1
    tex.needsUpdate = true
    marchMaterial.uniforms.uNoise.value = tex
    // compile now, while nobody is watching, so the first frame of cloud doesn't hitch
    const scene = new THREE.Scene()
    const cam = new THREE.OrthographicCamera()
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), marchMaterial), new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compositeMaterial))
    return core.compileAsync(scene, cam).then(() => {
      core.renderer.initTexture(tex)
      // allocate the march target and run both passes once, offscreen: their first use
      // mid-flight was a 17 ms frame
      const r = core.renderer
      const prev = r.getRenderTarget()
      r.setRenderTarget(pass.target)
      pass.marchQuad.render(r)
      compositeMaterial.uniforms.tDiffuse.value = pass.target.texture
      compositeMaterial.uniforms.tClouds.value = pass.target.texture
      pass.compQuad.render(r) // (into the same scratch target: only the program matters)
      r.setRenderTarget(prev)
      ready = true
    })
  })
    // never ready = the journey simply uses the fade (see flight.js)
    .catch((err) => console.warn('Clouds unavailable; the journey will fade instead', err))

  const u = marchMaterial.uniforms
  const _m4 = new THREE.Matrix4()

  return {
    pass,
    loading,
    get ready() {
      return ready
    },
    uniforms: u,
    whiteoutColor: compositeMaterial.uniforms.uWhiteoutColor.value,
    /**
     * camera: the camera being rendered. toLocal: Matrix4 taking that camera's world space
     * into local metres (identity for the rooftop scene).
     */
    setCamera(camera, toLocal) {
      camera.updateMatrixWorld()
      _m4.multiplyMatrices(toLocal, camera.matrixWorld)
      u.uCamPos.value.setFromMatrixPosition(_m4)
      u.uCamToLocal.value.setFromMatrix4(_m4)
      // the rotation part may carry the metres-per-unit scale; rays are normalised anyway
      u.uInvProj.value.copy(camera.projectionMatrixInverse)
      u.uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / pass.target.height
    },
    /**
     * march: run the raymarch. whiteout: 0..1 full-screen cloud. Everything off = the pass
     * is disabled and costs nothing.
     */
    set({ march = false, whiteout = 0, time = 0, steps, scale, detail = 1, hazeDist, fade = 1, skyGlow = 0, lodBias = 0, force = 1, ground = 0 }) {
      const doMarch = march && ready
      pass.raymarch = doMarch
      pass.enabled = doMarch || whiteout > 0.001
      compositeMaterial.uniforms.uWhiteout.value = whiteout
      u.uTime.value = time
      if (steps) u.uSteps.value = steps
      if (scale) pass.setScale(scale)
      u.uDetail.value = detail
      if (hazeDist) u.uHazeDist.value = hazeDist
      u.uFade.value = fade
      u.uSkyGlow.value = skyGlow
      u.uLodBias.value = lodBias
      u.uForce.value = force
      u.uGround.value = ground
    },
  }
}
