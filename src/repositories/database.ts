// Opens the database connection. Only files in repositories/ may use Prisma.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

export interface Database {
  prisma: PrismaClient;
  /** Resolves if the database answers, rejects if it does not. */
  ping: () => Promise<void>;
  close: () => Promise<void>;
}

export function createDatabase(url: string): Database {
  const adapter = new PrismaPg({ connectionString: url, connectionTimeoutMillis: 2000 });
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    ping: async () => {
      await prisma.$queryRaw`SELECT 1`;
    },
    close: () => prisma.$disconnect(),
  };
}
