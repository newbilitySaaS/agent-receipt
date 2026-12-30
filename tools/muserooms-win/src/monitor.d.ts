declare module "respawn" {
  import { EventEmitter } from "node:events";
  import { StdioOptions } from "node:child_process";
  function respawn(command: string[], options: {
    stdio: StdioOptions;
    sleep: number[];
    maxRestarts: number;
  }): EventEmitter & { start(): void };
  export = respawn;
}

declare module "watchdog-timer" {
  export function createWatchdogTimer(options: {
    timeout: number;
    onTimeout(event: { consequentTimeouts: number }): void;
  }): { reset(): void; destroy(): void };
}
