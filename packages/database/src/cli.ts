import { Database, migrationProfile } from './index.js';

const profile = migrationProfile(process.argv.slice(2));
const connectionString = process.env['WEPUU_DATABASE_URL'];
if (connectionString === undefined || connectionString.length === 0) throw new Error('WEPUU_DATABASE_URL is required');

const database = new Database({ connectionString, applicationName: 'wepuu-migrator' });
try {
  await database.migrate(profile);
  process.stdout.write('migrations applied\n');
} finally {
  await database.close();
}
