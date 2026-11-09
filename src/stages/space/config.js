import * as THREE from 'three'

// Earth radius is 1 scene unit. Everything in the space scene is sized from it.
export const EARTH_RADIUS = 1

// Direction TOWARD the sun (world space). Upper-left and behind the planet, so the
// camera sees a lit limb sweeping into a night side full of city lights.
export const SUN_DIRECTION = new THREE.Vector3(-1.0, 0.55, -0.7).normalize()

// Plane of the Milky Way (normal vector). Chosen so the band crosses the visible sky
// diagonally above the Earth. Stars and the galaxy glow both use it, so they line up.
export const MILKY_WAY_NORMAL = new THREE.Vector3(0.69, -0.69, -0.19).normalize()

// Rotation speeds in radians per second. Real Earth is ~7e-5; these are "felt", not real.
export const EARTH_SPIN = 0.012
export const CLOUD_DRIFT = 0.004 // extra spin on top of the Earth's, so clouds slide over the ground

// Earth maps load from jsDelivr (the same CDN that serves three.js), pinned to exact
// versions so they can never change underneath the site. Byte-identical to the copies
// in public/textures (verified by SHA-1). NASA Blue Marble / Black Marble derived.
const GLOBE = 'https://cdn.jsdelivr.net/npm/three-globe@2.45.6/example'
const PLANETS = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r169/examples/textures/planets'

export const TEXTURES = {
  day: `${GLOBE}/img/earth-blue-marble.jpg`,
  night: `${GLOBE}/img/earth-night.jpg`,
  clouds: `${GLOBE}/clouds/clouds.png`, // 4K, cloud density stored in the alpha channel
  normal: `${PLANETS}/earth_normal_2048.jpg`,
  specular: `${PLANETS}/earth_specular_2048.jpg`,
}

// Which channel of the cloud map holds the density: (r, g, b, a) weights.
// clouds.png → alpha. (The local greyscale public/textures/clouds.jpg would be red: 1,0,0,0.)
export const CLOUD_CHANNEL = new THREE.Vector4(0, 0, 0, 1)
