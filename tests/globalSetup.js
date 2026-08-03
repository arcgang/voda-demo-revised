"use strict";

const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs/promises");
const { Client } = require("pg");

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/voda_demo_test";

const PORT = parseInt(process.env.API_PORT || "3001", 10);

async function findSql(candidates) {
  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    try {
      return await fs.readFile(abs, "utf8");
    } catch {
      // try next
    }
  }
  throw new Error(`No SQL file found among: ${candidates.join(", ")}`);
}

async function applyMigrationAndSeed() {
  const client = new Client({ connectionString: TEST_DB_URL });
  await client.connect();
  try {
    const migrationSql = await findSql([
      "db/migration.sql",
      "db/migrate.sql",
      "db/migrations/001_init.sql",
      "db/migrations/V1__init.sql",
      "db/schema.sql",
    ]);
    await client.query(migrationSql);

    const seedSql = await findSql([
      "db/seed.sql",
      "db/seeds/markets.sql",
      "db/seeds/seed.sql",
    ]);
    await client.query(seedSql);
  } finally {
    await client.end();
  }
}

// Wait until the server returns HTTP 200 for the probe URL.
function waitForServer(timeout = 20000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeout;
    function attempt() {
      const req = http.get(
        `http://localhost:${PORT}/api/markets/ZA/catalog?category=sim`,
        (res) => {
          // Drain the response body so the socket is released.
          res.resume();
          if (res.statusCode === 200) {
            resolve();
          } else if (Date.now() >= deadline) {
            reject(
              new Error(
                `Server not ready after ${timeout}ms (last status: ${res.statusCode})`
              )
            );
          } else {
            setTimeout(attempt, 300);
          }
        }
      );
      req.on("error", () => {
        if (Date.now() >= deadline) {
          reject(new Error(`Server did not start within ${timeout}ms`));
        } else {
          setTimeout(attempt, 200);
        }
      });
    }
    attempt();
  });
}

module.exports = async function globalSetup() {
  // Migrate and seed the test DB before the server starts so that the server
  // can answer catalog queries correctly from its very first request.
  await applyMigrationAndSeed();

  const serverPath = path.resolve(__dirname, "../src/server.js");
  const child = spawn(process.execPath, [serverPath], {
    stdio: "inherit",
    detached: false,
    env: {
      ...process.env,
      // Ensure the server child process uses the same test DB as the tests.
      TEST_DATABASE_URL: TEST_DB_URL,
      API_PORT: String(PORT),
    },
  });

  process.env.__TEST_SERVER_PID__ = String(child.pid);

  // Block until the server is confirmed healthy (HTTP 200), not just alive.
  await waitForServer();
};
