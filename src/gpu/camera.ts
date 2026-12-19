/**
 * An orbit camera looking at the centre of the unit cube [−0.5, 0.5]³.
 * The same basis drives the GPU ray marcher and CPU picking (for painting),
 * so a click always lands where the pixel shows.
 */
export type Vec3 = [number, number, number];

export interface OrbitCamera {
  /** Rotation around the vertical axis, radians. */
  yaw: number;
  /** Elevation, radians, kept within ±89°. */
  pitch: number;
  /** Distance from the centre, in cube widths. */
  distance: number;
  /** Vertical field of view, radians. */
  fov: number;
}

export interface CameraBasis {
  readonly position: Vec3;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly tanHalfFov: number;
}

export const defaultCamera = (): OrbitCamera => ({ yaw: 1.95, pitch: 0.3, distance: 1.7, fov: (40 * Math.PI) / 180 });

const PITCH_LIMIT = (89 * Math.PI) / 180;

export function orbit(cam: OrbitCamera, dYaw: number, dPitch: number): void {
  cam.yaw += dYaw;
  cam.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, cam.pitch + dPitch));
}

export function zoom(cam: OrbitCamera, factor: number): void {
  cam.distance = Math.max(0.9, Math.min(5, cam.distance * factor));
}

const normalize = ([x, y, z]: Vec3): Vec3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function cameraBasis(cam: OrbitCamera): CameraBasis {
  const cp = Math.cos(cam.pitch);
  const position: Vec3 = [
    cam.distance * cp * Math.cos(cam.yaw),
    cam.distance * Math.sin(cam.pitch),
    cam.distance * cp * Math.sin(cam.yaw),
  ];
  const forward = normalize([-position[0], -position[1], -position[2]]);
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return { position, forward, right, up, tanHalfFov: Math.tan(cam.fov / 2) };
}

/**
 * Direction of the ray through a point on screen, given in normalised device
 * coordinates (−1..1, y up).
 */
export function rayDirection(b: CameraBasis, ndcX: number, ndcY: number, aspect: number): Vec3 {
  const sx = ndcX * aspect * b.tanHalfFov;
  const sy = ndcY * b.tanHalfFov;
  return normalize([
    b.forward[0] + sx * b.right[0] + sy * b.up[0],
    b.forward[1] + sx * b.right[1] + sy * b.up[1],
    b.forward[2] + sx * b.right[2] + sy * b.up[2],
  ]);
}
