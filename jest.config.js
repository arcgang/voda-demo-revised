/** @type {import('jest').Config} */
module.exports = {
  testTimeout: 60000,
  // Serial execution is required: test 03 drops all tables mid-suite, which
  // races with suites 01 and 04 when workers run in parallel.
  maxWorkers: 1,
  projects: [
    {
      displayName: "accessibility",
      preset: "ts-jest",
      testEnvironment: "jsdom",
      testMatch: ["<rootDir>/tests/accessibility/**/*.test.ts"],
      transform: {
        "^.+\\.tsx?$": ["ts-jest", { tsconfig: { jsx: "react" } }],
      },
    },
    {
      displayName: "migration",
      preset: "ts-jest",
      testEnvironment: "node",
      testMatch: ["<rootDir>/tests/migration/**/*.test.ts"],
    },
  ],
};
