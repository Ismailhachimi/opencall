import { appendFile, readFile } from 'node:fs/promises';
import { Injectable, Logger } from '@nestjs/common';
import { Storage } from '../common/storage.js';

/** One erased number: a keyed hash, and what this number had asked. */
export interface ErasedNumber {
  id: string;
  workspaceId: string;
  hash: string;
  at: string;
  doNotCall: boolean;
  neverRecord: boolean;
}

/**
 * The erasures, once more, in a file outside the database: a database restored from a backup has forgotten the ones
 * made since. One line of JSON each, only ever added to. It holds no phone number.
 */
@Injectable()
export class ErasureJournal {
  private readonly log = new Logger(ErasureJournal.name);

  constructor(private readonly storage: Storage) {}

  private get path() {
    return this.storage.path('erasures.jsonl');
  }

  async add(rows: ErasedNumber[]) {
    // Starts on a new line: a crash may have left the last one unfinished.
    const lines = rows.map((r) => `\n${JSON.stringify(r)}`).join('');
    await appendFile(this.path, lines, { mode: 0o600, flush: true });
  }

  async read(): Promise<ErasedNumber[]> {
    const text = await readFile(this.path, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    return text.split('\n').flatMap((line) => {
      if (!line) return [];
      try {
        return [JSON.parse(line) as ErasedNumber];
      } catch {
        this.log.warn('Skipped an unreadable line in the list of erasures');
        return [];
      }
    });
  }
}
