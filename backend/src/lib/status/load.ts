import os from 'node:os';

/** How busy the machine is, as whole percentages: nothing about what it is or how big. */
export interface LoadView {
  cpu: number;
  memory: number;
}

const percent = (share: number) => Math.min(100, Math.max(0, Math.round(share * 100)));

export function loadView(m: {
  load1: number;
  cores: number;
  free: number;
  total: number;
}): LoadView {
  return { cpu: percent(m.load1 / Math.max(1, m.cores)), memory: percent(1 - m.free / m.total) };
}

/** Read from the kernel; inside a container these are the host's (or VM's) numbers, which is what is wanted. */
export const measureLoad = (): LoadView =>
  loadView({
    load1: os.loadavg()[0] ?? 0,
    cores: os.availableParallelism(),
    free: os.freemem(),
    total: os.totalmem(),
  });
