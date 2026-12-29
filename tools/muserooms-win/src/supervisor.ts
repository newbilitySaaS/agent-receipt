import { ChildProcess } from "node:child_process";
import respawn = require("respawn");
import { createWatchdogTimer } from "watchdog-timer";
import { openLog } from "./logging";

// Run under Electron's Node runtime, outside the kiosk's process and event loop.
const log = openLog(process.argv[2], "watchdog");
delete process.env.ELECTRON_RUN_AS_NODE;
process.env.MUSEROOMS_SUPERVISED = "1";
const monitor = respawn([process.execPath], {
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
  child.on("message", message => {
    if (message === "alive") heartbeat.reset();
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
