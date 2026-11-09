varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;

void main() {
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 posW = modelMatrix * vec4(position, 1.0);
  vPosW = posW.xyz;
  gl_Position = projectionMatrix * viewMatrix * posW;
}
