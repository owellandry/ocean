import * as THREE from 'three';
import { activeGrassCells, hexCenter, type GrassCell, type GrassSectorRequest } from '@/features/terrain';

export class GrassSectorVisibility {
  private readonly cameraViewProjection = new THREE.Matrix4();
  private readonly viewFrustum = new THREE.Frustum();
  private readonly visibleCenter = new THREE.Vector3();
  private readonly visibleBounds = new THREE.Sphere(new THREE.Vector3(), 0);

  constructor(private readonly request: GrassSectorRequest) {}

  cellsInView(x: number, z: number, camera: THREE.PerspectiveCamera): GrassCell[] {
    camera.updateMatrixWorld(true);
    this.cameraViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.viewFrustum.setFromProjectionMatrix(this.cameraViewProjection);

    return activeGrassCells(x, z, this.request.hexSide, this.request.rings, this.request.mapSize).filter((cell) => {
      const center = hexCenter(cell.q, cell.r, this.request.hexSide);
      this.visibleCenter.set(center.x, this.request.maxHeight / 2, center.z);
      this.visibleBounds.center.copy(this.visibleCenter);
      this.visibleBounds.radius = this.request.hexSide + this.request.maxHeight;
      return this.viewFrustum.intersectsSphere(this.visibleBounds);
    });
  }
}
