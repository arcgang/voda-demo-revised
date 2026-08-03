/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.ts"],
  testTimeout: 60000,
  // Single worker ensures the teardown in 03_idempotency_and_reset does not
  // race with API test seeding that depends on the same shared database.
  maxWorkers: 1,
  forceExit: true,
};
