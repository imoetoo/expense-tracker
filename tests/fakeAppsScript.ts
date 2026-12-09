// Runs apps-script/Code.gs outside Google, against an in-memory sheet.
// The tests use it, and so does the local stand-in server in mock-sheet-server.ts.
import { readFileSync } from 'node:fs';

type Cell = string | number | Date;

export class FakeSheet {
  cells: Cell[][] = [];

  /** Like Sheets, the last row is the last one that has any content. */
  getLastRow(): number {
    for (let i = this.cells.length - 1; i >= 0; i--) {
      if (this.cells[i]?.some((cell) => cell !== '' && cell !== undefined)) return i + 1;
    }
    return 0;
  }

  getRange(row: number | string, col = 1, height = 1, width = 1) {
    const sheet = this;
    const range = {
      setValues(values: Cell[][]) {
        if (typeof row !== 'number') throw new Error('setValues needs a numeric range');
        if (values.length !== height || values.some((r) => r.length !== width)) {
          throw new Error('The data does not match the size of the range.');
        }
        values.forEach((line, i) => {
          const target = (sheet.cells[row - 1 + i] ??= []);
          line.forEach((value, j) => {
            target[col - 1 + j] = value;
          });
        });
        return range;
      },
      getValues(): Cell[][] {
        if (typeof row !== 'number') throw new Error('getValues needs a numeric range');
        return Array.from({ length: height }, (_, i) =>
          Array.from({ length: width }, (_, j) => sheet.cells[row - 1 + i]?.[col - 1 + j] ?? ''),
        );
      },
      getDisplayValues(): string[][] {
        return range.getValues().map((line) => line.map(String));
      },
      clearContent() {
        if (typeof row !== 'number') throw new Error('clearContent needs a numeric range');
        for (let i = 0; i < height; i++) {
          const target = sheet.cells[row - 1 + i];
          if (target) for (let j = 0; j < width; j++) target[col - 1 + j] = '';
        }
        return range;
      },
      setFontWeight: () => range,
      setNumberFormat: () => range,
    };
    return range;
  }

  deleteRow(row: number) {
    this.cells.splice(row - 1, 1);
  }

  setFrozenRows() {}

  /** Data rows below the header, as plain arrays. */
  dataRows(): Cell[][] {
    return this.cells.slice(1, this.getLastRow());
  }
}

export interface FakeScript {
  sheet: FakeSheet;
  /** Sends a request the way the web app would receive it. Returns the parsed JSON answer. */
  post(body: Record<string, unknown>): Record<string, any>;
}

export function loadScript(secret: string): FakeScript {
  const source = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8').replace(
    '__SECRET__',
    secret,
  );
  const sheet = new FakeSheet();
  const sheets = new Map<string, FakeSheet>();

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getName: () => 'Test spreadsheet',
      getSpreadsheetTimeZone: () => 'UTC',
      getSheetByName: (name: string) => sheets.get(name) ?? null,
      insertSheet: (name: string) => {
        sheets.set(name, sheet);
        return sheet;
      },
    }),
  };
  const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }),
  };
  const Utilities = {
    formatDate: (date: Date) => date.toISOString().slice(0, 10),
  };

  const build = new Function(
    'SpreadsheetApp',
    'LockService',
    'ContentService',
    'Utilities',
    `${source}\nreturn { doPost: doPost };`,
  );
  const script = build(SpreadsheetApp, LockService, ContentService, Utilities);

  return {
    sheet,
    post: (body) => JSON.parse(script.doPost({ postData: { contents: JSON.stringify(body) } }).text),
  };
}
