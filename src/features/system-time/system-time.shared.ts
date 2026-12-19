export interface SystemTimePayload {
  message: string;
  timestamp: number;
}

export interface SystemTimeGateway {
  getSystemTime(): Promise<SystemTimePayload>;
}

export interface SystemTimeViewModel {
  result: string;
  onRequest(): Promise<void>;
}
