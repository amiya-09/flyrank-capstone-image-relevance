// Integration tests change whatever database they run on, so it must never be the real one.
import { config as loadDotenv } from "dotenv";

loadDotenv({ quiet: true });

const DEFAULT_URL = "postgresql://app:app@localhost:5440/image_relevance_test";

export const testDatabaseUrl = process.env["TEST_DATABASE_URL"] || DEFAULT_URL;

const databaseName = new URL(testDatabaseUrl).pathname.slice(1);
if (!databaseName.endsWith("_test")) {
  throw new Error(`Refusing to run tests on "${databaseName}": the name must end in _test`);
}
