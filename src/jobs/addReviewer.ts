// Adds a person who may review, and shows their password once: `npm run reviewer -- amiya`.
// For a name that is already there, it makes a new password and ends their logins.
import { config as loadDotenv } from "dotenv";
import { InvalidEnvError, loadEnv } from "../config/env.js";
import { createDatabase } from "../repositories/database.js";
import { createReviewerRepository } from "../repositories/reviewerRepository.js";
import { reviewerNameSchema } from "../schemas/api.schema.js";
import { giveNewPassword } from "../services/login.js";

loadDotenv({ quiet: true });

const [given, ...extra] = process.argv.slice(2);
const name = reviewerNameSchema.safeParse(given);

if (!given || extra.length > 0) {
  console.error("Give one name, for example: npm run reviewer -- amiya");
  process.exitCode = 1;
} else if (!name.success) {
  console.error(`This name cannot be used: it ${name.error.issues[0]?.message}`);
  process.exitCode = 1;
} else {
  try {
    const database = createDatabase(loadEnv(process.env).DATABASE_URL);
    try {
      const { password, change } = await giveNewPassword(name.data, createReviewerRepository(database.prisma));
      console.log(change === "added" ? `Added the reviewer ${name.data}.` : `${name.data} has a new password.`);
      console.log(`Password: ${password}`);
      console.log("Save it now. It is not shown again. If you lose it, run this again to get a new one.");
    } finally {
      await database.close();
    }
  } catch (error) {
    // This one already says what to fix. Anything else is unexpected, so show all of it.
    console.error(error instanceof InvalidEnvError ? error.message : error);
    process.exitCode = 1;
  }
}
