import log = require("electron-log/node");
import { join } from "node:path";

export function openLog(directory: string, name: string) {
  const file = log.transports.file;
  // electron-log/node resolves app metadata before calling resolvePathFn.
  // Scheduled launches can start outside the project with no package.json.
  file.setAppName("muserooms-win");
  file.resolvePathFn = () => join(directory, name + ".log");
  file.maxSize = 2 * 1024 * 1024;
  file.sync = true;
  file.format = "[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] [pid=" + process.pid + "] {text}";
  log.transports.console.level = false;
  log.errorHandler.startCatching({ showDialog: false });
  return log;
}
