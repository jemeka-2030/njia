import { loadDotEnvFile } from '../config/dotenv.js';
import { ConfigService } from '../config/env.js';
import { createDb } from '../db/db.js';

import { migrate } from '../db/migrate.js';

loadDotEnvFile();

const db = createDb(new ConfigService().get('DATABASE_URL'));
migrate(db)
  .then((applied) => {
    console.log(`migrations applied: ${applied.length ? applied.map((m) => m.name).join(', ') : 'none (already up to date)'}`);
    return db.close();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
