import { TauriOceanGateway } from './adapters/tauri/tauri-ocean-gateway';
import { OceanPage } from './presentation/pages/ocean-page';

const gateway = new TauriOceanGateway();

export default function App() {
  return <OceanPage gateway={gateway} />;
}
