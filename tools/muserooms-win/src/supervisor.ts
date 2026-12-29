import { ChildProcess } from "node:child_process";
import { isAbsolute } from "node:path";
import respawn = require("respawn");
import { createWatchdogTimer } from "watchdog-timer";
import { openLog } from "./logging";

// Standalone Node cannot launch the Electron UI using its own executable.
const [, , logDirectory, appPath, kioskExecutable = process.execPath] = process.argv;
const log = openLog(logDirectory, "watchdog");
if (!appPath || !isAbsolute(appPath) || !isAbsolute(kioskExecutable)) {
  log.error("Expected absolute kiosk paths", { kioskExecutable, appPath });
  process.exit(1);
}
log.info("supervisor starting", { runtime: process.execPath, kioskExecutable, appPath, logDirectory });
delete process.env.ELECTRON_RUN_AS_NODE;
process.env.MUSEROOMS_SUPERVISED = "1";
process.env.MUSEROOMS_LOG_DIRECTORY = logDirectory;
const monitor = respawn([kioskExecutable, appPath], {
  stdio: ["ignore", "ignore", "ignore", "ipc"],
  sleep: [2000, 5000, 15000],
  maxRestarts: 5
});

let stopReason: string | undefined;
monitor.on("spawn", (child: ChildProcess) => {
  log.info("watching kiosk", child.pid);
  const heartbeat = createWatchdogTimer({
    timeout: 30000,
    onTimeout({ consequentTimeouts }) {
      log.warn("main missed heartbeat", child.pid, consequentTimeouts);
      // One overdue timer can fire immediately after system resume.
      if (consequentTimeouts >= 2 && !stopReason) {
        log.error("main unresponsive, requesting replacement", child.pid);
        child.kill("SIGKILL");
      }
    }
  });
  let received = 0;
  child.on("message", message => {
    if (message === "alive") {
      heartbeat.reset();
      received++;
      if (received === 1 || received % 12 === 0) {
        log.info("heartbeat received", { pid: child.pid, received });
      }
    }
    if (typeof message === "string" && message.startsWith("stop:")) {
      stopReason = message;
      log.info("stopping with kiosk", message);
    }
  });
  child.once("exit", () => heartbeat.destroy());
});
monitor.on("exit", (code, signal) => {
  log.info("kiosk exit", { code, signal, reason: stopReason || "unexpected" });
  // respawn emits exit before scheduling a restart. End this supervisor on intent.
  if (stopReason) process.exit(0);
});
monitor.on("warn", error => log.error("supervisor error", error));
monitor.on("sleep", () => log.warn("restart scheduled"));
monitor.on("crash", () => log.error("restart limit or spawn failure, stopping"));
monitor.start();
