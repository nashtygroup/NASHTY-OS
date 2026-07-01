/**
 * SINGLE SOURCE OF TRUTH — DATABASE CONFIGURATION
 * 
 * ALL services MUST use this shared database path.
 * NO local database files allowed.
 */

const path = require("path");

// SINGLE DATABASE PATH
const DB_PATH = path.resolve(__dirname, "../shared/database/nashty.db");

// GUARD: Prevent usage of deprecated local databases
function validateDatabasePath() {
  const forbiddenPaths = [
    "backoffice/backend/data",
    "backoffice\\backend\\data"
  ];
  
  const envPath = process.env.DATABASE_PATH || "";
  
  for (const forbidden of forbiddenPaths) {
    if (envPath.includes(forbidden)) {
      throw new Error(
        `FORBIDDEN: Local database path detected: ${envPath}\n` +
        `All services must use shared database: ${DB_PATH}`
      );
    }
  }
}

// Run validation
validateDatabasePath();

module.exports = {
  DB_PATH,
  DATABASE_PATH: DB_PATH,
  validateDatabasePath
};
