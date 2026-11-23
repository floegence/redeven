export type SysMonitorSortBy = 'cpu' | 'memory';

export type SysMonitorProcessInfo = {
  pid: number;
  name: string;
  cpuPercent: number;
  memoryBytes: number;
  username: string;
};

export type SysMonitorSnapshot = {
  cpuUsage: number;
  cpuCores: number;
  loadAverage?: number[];
  memoryTotalBytes: number;
  memoryUsedBytes: number;

  networkBytesReceived: number;
  networkBytesSent: number;
  networkSpeedReceived: number;
  networkSpeedSent: number;

  platform: string;

  processes: SysMonitorProcessInfo[];
  timestampMs: number;
};

export type SysMonitorRequest = {
  sortBy?: SysMonitorSortBy;
  systemOnly?: boolean;
};

export type SysMonitorKillProcessRequest = {
  pid: number;
};

export type SysMonitorKillProcessResponse = {
  ok: boolean;
  pid: number;
};
