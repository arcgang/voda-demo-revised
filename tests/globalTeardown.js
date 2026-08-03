"use strict";

module.exports = async function globalTeardown() {
  const pid = parseInt(process.env.__TEST_SERVER_PID__ || "0", 10);
  if (pid) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // process may have already exited
    }
  }
};
