import { Global, Module } from '@nestjs/common';
import { SqlLedger } from './sql-ledger.js';

@Global()
@Module({ providers: [SqlLedger], exports: [SqlLedger] })
export class LedgerModule {}
