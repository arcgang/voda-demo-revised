// Inject TEST_DATABASE_URL before any src module is imported so that src/db.ts
// picks up the test database rather than DATABASE_URL (which points to the
// SDLC infrastructure database in the CI environment).
if (!process.env.TEST_DATABASE_URL) {
  process.env.TEST_DATABASE_URL =
    "postgresql://postgres:postgres@localhost:5432/voda_demo_test";
}
