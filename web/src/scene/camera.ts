import { OrthographicCamera } from "three";

interface CameraFraming {
  baseHeight: number;
  minimumWidth: number;
}

export function createWorldCamera(aspect: number, mapRadius: number): OrthographicCamera {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, mapRadius * 12);
  const distance = mapRadius * 2.8;
  camera.up.set(0, 0, -1);
  camera.position.set(0, distance, 0);
  camera.lookAt(0, 0, 0);
  camera.userData.framing = {
    baseHeight: Math.min(mapRadius * 1.85, 96),
    minimumWidth: Math.min(mapRadius * 2.2, 112),
  } satisfies CameraFraming;
  resizeWorldCamera(camera, aspect);
  camera.updateMatrixWorld();
  return camera;
}

export function resizeWorldCamera(camera: OrthographicCamera, aspect: number): void {
  const { baseHeight, minimumWidth } = camera.userData.framing as CameraFraming;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const height = Math.max(baseHeight, minimumWidth / safeAspect);
  camera.left = (-height * safeAspect) / 2;
  camera.right = (height * safeAspect) / 2;
  camera.top = height / 2;
  camera.bottom = -height / 2;
  camera.updateProjectionMatrix();
}
