import * as THREE from 'three';
import { activeGrassCells, hexCenter, type GrassCell, type GrassSectorRequest } from '@/features/terrain';

export class GrassSectorVisibility {
  private readonly cameraViewProjection = new THREE.Matrix4();
  private readonly viewFrustum = new THREE.Frustum();
  private readonly visibleCenter = new THREE.Vector3();
  private readonly visibleBounds = new THREE.Sphere(new THREE.Vector3(), 0);
  private readonly predictedCamera = new THREE.PerspectiveCamera();
  private readonly predictedViewProjection = new THREE.Matrix4();

  constructor(private readonly request: GrassSectorRequest) {}

  cellsInView(x: number, z: number, camera: THREE.PerspectiveCamera): GrassCell[] {
    camera.updateMatrixWorld(true);
    this.cameraViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return this.cellsInFrustum(x, z, camera, this.cameraViewProjection);
  }

  cellsInPredictedView(
    x: number,
    z: number,
    camera: THREE.PerspectiveCamera,
    yawOffset: number,
  ): GrassCell[] {
    this.predictedCamera.copy(camera);
    this.predictedCamera.position.copy(camera.position);
    this.predictedCamera.rotation.copy(camera.rotation);
    this.predictedCamera.rotation.y += yawOffset;
    this.predictedCamera.updateMatrixWorld(true);
    this.predictedViewProjection.multiplyMatrices(
      this.predictedCamera.projectionMatrix,
      this.predictedCamera.matrixWorldInverse,
    );
    return this.cellsInFrustum(x, z, this.predictedCamera, this.predictedViewProjection);
  }

  private cellsInFrustum(
    x: number,
    z: number,
    camera: THREE.PerspectiveCamera,
    viewProjection: THREE.Matrix4,
  ): GrassCell[] {
    this.viewFrustum.setFromProjectionMatrix(viewProjection);
    return activeGrassCells(x, z, this.request.hexSide, this.request.rings, this.request.mapSize).filter((cell) => {
      const center = hexCenter(cell.q, cell.r, this.request.hexSide);
      this.visibleCenter.set(center.x, this.request.maxHeight / 2, center.z);
      this.visibleBounds.center.copy(this.visibleCenter);
      this.visibleBounds.radius = this.request.hexSide + this.request.maxHeight;
      return this.viewFrustum.intersectsSphere(this.visibleBounds);
    });
  }
}
