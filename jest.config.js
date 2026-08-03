/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.ts"],
  testTimeout: 60000,
  // Serial execution is required: test 03 drops all tables mid-suite, which
  // races with suites 01 and 04 when workers run in parallel.
  maxWorkers: 1,
};
