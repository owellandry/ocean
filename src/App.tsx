import { GreetingAdapter } from './adapters/tauri/greeting-adapter';
import { SystemTimeAdapter } from './adapters/tauri/system-time-adapter';
import { OceanPage } from './presentation/pages/ocean-page';

const greetingGateway = new GreetingAdapter();
const systemTimeGateway = new SystemTimeAdapter();

export default function App() {
  return (
    <OceanPage
      greetingGateway={greetingGateway}
      systemTimeGateway={systemTimeGateway}
    />
  );
}
