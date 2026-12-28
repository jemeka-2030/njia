import { loadDotEnvFile } from '../config/dotenv.js';
import { ConfigService } from '../config/env.js';
import { createDb } from '../db/db.js';

import { migrate } from '../db/migrate.js';
import { seedReferenceData } from '../seed/reference-data.js';

loadDotEnvFile();

const db = createDb(new ConfigService().get('DATABASE_URL'));
migrate(db)
  .then(() => seedReferenceData(db))
  .then((n) => {
    console.log(`seeded: ${n.fareRules} fare rule(s), ${n.zones} zone(s), ${n.stages} stage(s)`);
    return db.close();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
