import {
  conformGrassSectorToTerrain,
  generateGrassSector,
  type GrassSectorRequest,
} from '@/features/terrain';

interface GrassWorkerRequest {
  request: GrassSectorRequest;
  q: number;
  r: number;
}

interface GrassWorkerScope {
  onmessage: ((event: MessageEvent<GrassWorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as GrassWorkerScope;

workerScope.onmessage = (event) => {
  const { request, q, r } = event.data;
  try {
    const sector = generateGrassSector(request, q, r);
    if (!sector || !conformGrassSectorToTerrain(sector)) {
      workerScope.postMessage({ q, r, matrices: null });
      return;
    }

    const buffer = sector.matrices.buffer as ArrayBuffer;
    workerScope.postMessage({ q, r, matrices: buffer }, [buffer]);
  } catch (error) {
    workerScope.postMessage({
      q,
      r,
      matrices: null,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
