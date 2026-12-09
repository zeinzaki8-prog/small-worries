import * as THREE from 'three'

/**
 * Greater Cairo beyond the modelled city: one flat mesh out to the horizon, so climbing off
 * the roof shows the city's lights running on for tens of kilometres instead of a dark plain.
 *
 * Cost: a single draw call and a short fragment shader (two value-noise lookups, a hash per
 * street block). It discards everything over the modelled city and the Nile mesh, so it only
 * shades the ground those don't cover. Near the eye it is a grid of sodium street lights;
 * once a pixel spans whole blocks it becomes their average glow, so it never shimmers.
 * It is the same night ground the cloud pass draws under the deck (transition/clouds.js),
 * so what you see through gaps in the cloud carries on what you saw below them.
 *
 * `hole`: the modelled ground's rectangle; `river`: the Nile's banks; `riverLength` and
 * `cornicheLength`: how far the Nile mesh and our corniche strip run either side of the roof;
 * `bandEast`: where the corniche strip ends inland.
 */
export function createOutskirts({ hole, river, riverLength, cornicheLength, bandEast, radius = 42000 }) {
  const centre = (river.east + river.west) / 2
  const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1)
  geometry.rotateX(-Math.PI / 2)

  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uHole: { value: new THREE.Vector4(hole.x0, hole.x1, hole.z0, hole.z1) },
        uRiver: { value: new THREE.Vector3(centre, (river.east - river.west) / 2, riverLength) },
        uBand: { value: new THREE.Vector2(river.west, bandEast) },
        uLengths: { value: new THREE.Vector2(riverLength, cornicheLength) },
        uRadius: { value: radius },
      },
    ]),
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec4 uHole;   // x0, x1, z0, z1 of the modelled ground
      uniform vec3 uRiver;  // centre x, half width, length of the Nile mesh either side
      uniform vec2 uBand;   // the Nile mesh and our corniche, west to east
      uniform vec2 uLengths; // how far each runs either side of the roof: Nile, corniche
      uniform float uRadius;
      varying vec3 vWorld;
      #include <fog_pars_fragment>

      float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
      }

      void main() {
        vec2 xz = vWorld.xz;
        if (xz.x > uHole.x && xz.x < uHole.y && xz.y > uHole.z && xz.y < uHole.w) discard; // the modelled city
        float r = length(xz);
        if (r > uRadius) discard;
        // the Nile runs on, bending gently once past the end of its own mesh
        float past = max(abs(xz.y) - uRiver.z, 0.0);
        float bank = abs(xz.x - uRiver.x + sign(xz.y) * 900.0 * sin(past / 21000.0));
        // the Nile mesh and the corniche are there (each as long as its own mesh)
        float len = xz.x < uRiver.x + uRiver.y ? uLengths.x : uLengths.y;
        if (abs(xz.y) < len && xz.x > uBand.x && xz.x < uBand.y) discard;
        float pixelMetres = length(fwidth(xz));

        vec3 col;
        if (bank < uRiver.y) {
          col = vec3(0.006, 0.006, 0.011); // dark water, a little sky in it
        } else {
          // dense Cairo thinning out over ~15 km, then scattered towns and villages
          float towns = smoothstep(0.62, 0.8, vnoise(xz / 6000.0 + 11.0));
          float urban = exp(-r / 15000.0) + 0.45 * towns;
          // each district has its own street grid: its own angle and block size
          vec2 district = floor(xz / 2600.0);
          float ang = hash12(district) * 1.57;
          vec2 q = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * xz / mix(45.0, 110.0, hash12(district + 7.3));
          vec2 f = abs(fract(q) - 0.5);
          float line = smoothstep(0.43, 0.5, max(f.x, f.y));
          float lamps = 0.25 + 0.75 * smoothstep(0.3, 0.5, abs(fract((q.x + q.y) * 4.0) - 0.5)); // lamps, not tubes
          float block = hash12(floor(q));
          // lit windows scattered through each block, like the modelled city's
          vec2 w = floor(q * 7.0);
          float windows = step(0.9, hash12(w + 0.5)) * (0.35 + 0.4 * hash12(w + 9.1));
          float street = line * lamps * (0.45 + 0.55 * block) + windows * (1.0 - line) + step(0.97, block) * 0.2;
          // dark patches: parks, cemeteries, farmland, the edge of the desert (two scales of
          // noise, so they're ragged rather than round)
          float unlit = mix(0.3, 1.0, smoothstep(0.2, 0.42, vnoise(xz / 1300.0 + 3.7) * 0.7 + vnoise(xz / 420.0 - 5.1) * 0.3)); // dimmer, never a hole
          // some districts brighter than others
          float bright = 0.55 + 0.75 * vnoise(xz / 1500.0 + 21.0);
          // once a pixel spans whole blocks, their average glow (no shimmer)
          float lights = mix(street, 0.2, smoothstep(12.0, 70.0, pixelMetres)) * unlit * bright;
          // the ring road and the arterials out of the city: lines of sodium light, drawn
          // at least a pixel wide and dimmed by how much of that pixel they fill (no shimmer)
          float wRoad = 16.0;
          float cover = wRoad / max(pixelMetres, wRoad);
          float soft = wRoad + pixelMetres;
          float roads = 1.0 - smoothstep(0.0, soft, abs(r - 11500.0 - 600.0 * sin(atan(xz.y, xz.x) * 3.0)));
          roads = max(roads, 1.0 - smoothstep(0.0, soft, abs(dot(xz, vec2(0.8, 0.6)) - 900.0)));
          roads = max(roads, 1.0 - smoothstep(0.0, soft, abs(dot(xz, vec2(-0.45, 0.89)) + 400.0)));
          roads = max(roads, 1.0 - smoothstep(0.0, soft, abs(dot(xz, vec2(0.98, -0.2)) - 6200.0)));
          lights += roads * cover * 0.8 * exp(-r / 14000.0);
          col = vec3(0.012, 0.01, 0.01) + vec3(1.0, 0.52, 0.2) * lights * urban * 0.75; // street glow under the blocks
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'Outskirts'
  mesh.matrixAutoUpdate = false
  mesh.updateMatrix()
  mesh.frustumCulled = false // one quad bigger than the view: always drawn when the city is
  return mesh
}
