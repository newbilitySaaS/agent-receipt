import log = require("electron-log/node");
import { join } from "node:path";

export function openLog(directory: string, name: string) {
  const file = log.transports.file;
  file.resolvePathFn = () => join(directory, name + ".log");
  file.maxSize = 2 * 1024 * 1024;
  file.sync = true;
  file.format = "[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] [pid=" + process.pid + "] {text}";
  log.transports.console.level = false;
  log.errorHandler.startCatching({ showDialog: false });
  return log;
}
