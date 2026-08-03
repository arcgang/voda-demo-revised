/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.ts"],
  testTimeout: 60000,
  // All test suites share one PostgreSQL test database; parallel workers
  // would run concurrent DDL (migration.sql) against the same tables and
  // deadlock. Serial execution is the correct constraint here.
  maxWorkers: 1,
};
