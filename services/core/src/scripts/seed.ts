import { loadDotEnvFile } from '../config/dotenv.js';
import { ConfigService } from '../config/env.js';
import { createDb } from '../db/db.js';

import { migrate } from '../db/migrate.js';
import { seedDemoStaff, seedReferenceData } from '../seed/reference-data.js';

loadDotEnvFile();

const db = createDb(new ConfigService().get('DATABASE_URL'));
migrate(db)
  .then(() => seedReferenceData(db))
  .then((n) => seedDemoStaff(db).then((staff) => ({ n, staff })))
  .then(({ n, staff }) => {
    console.log(`seeded: ${n.fareRules} fare rule(s), ${n.zones} zone(s), ${n.stages} stage(s)`);
    console.log(`demo console admin: ${staff.adminPhone ?? 'none (production never seeds staff)'}`);
    return db.close();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
