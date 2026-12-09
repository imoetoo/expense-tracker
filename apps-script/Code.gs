/**
 * Expense tracker: Google Sheets sync.
 *
 * Paste this file into Extensions > Apps Script of the spreadsheet that should
 * receive your transactions, then deploy it as a web app (Execute as: Me,
 * Who has access: Anyone). The app sends every change to the web app URL.
 *
 * The app fills in SECRET when it shows you this script. Requests without the
 * same secret are rejected, so the URL alone is not enough to write to the sheet.
 */
var SECRET = '__SECRET__';
var SHEET_NAME = 'Transactions';
var HEADERS = [
  'ID', 'Date', 'Type', 'Category', 'Account', 'Account type', 'To account',
  'Amount', 'Signed amount', 'Description', 'Updated at', 'Refund of'
];
// Plain text columns keep a description such as "=1+1" from running as a formula.
var TEXT_COLUMNS = ['A', 'C', 'D', 'E', 'F', 'G', 'J', 'K', 'L'];
var TYPE_LABELS = { expense: 'Spending', income: 'Income', transfer: 'Transfer' };

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var request = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET === '__' + 'SECRET__' || request.secret !== SECRET) {
      return respond({ ok: false, error: 'The secret in the app does not match the secret in the script.' });
    }
    lock.waitLock(20000);
    locked = true;
    var sheet = getSheet();
    if (request.action === 'ping') {
      return respond({
        ok: true,
        spreadsheet: SpreadsheetApp.getActiveSpreadsheet().getName(),
        rows: Math.max(0, sheet.getLastRow() - 1)
      });
    }
    if (request.action === 'batch') {
      applyBatch(sheet, request.ops || []);
      return respond({ ok: true, rows: Math.max(0, sheet.getLastRow() - 1) });
    }
    if (request.action === 'replace') {
      replaceAll(sheet, request.rows || []);
      return respond({ ok: true, rows: Math.max(0, sheet.getLastRow() - 1) });
    }
    if (request.action === 'list') {
      return respond({ ok: true, rows: readRows(sheet) });
    }
    return respond({ ok: false, error: 'Unknown action: ' + request.action });
  } catch (err) {
    return respond({ ok: false, error: String((err && err.message) || err) });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function doGet() {
  return respond({ ok: true, message: 'Expense tracker sync is running. The app talks to this URL with POST.' });
}

function respond(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

function getSheet() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(SHEET_NAME) || book.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    for (var i = 0; i < TEXT_COLUMNS.length; i++) {
      sheet.getRange(TEXT_COLUMNS[i] + ':' + TEXT_COLUMNS[i]).setNumberFormat('@');
    }
    sheet.getRange('B:B').setNumberFormat('yyyy-mm-dd');
    sheet.getRange('H:I').setNumberFormat('0.00');
  } else if (String(sheet.getRange(1, HEADERS.length, 1, 1).getValues()[0][0]) !== HEADERS[HEADERS.length - 1]) {
    // A sheet created before the "Refund of" column existed gets the new header.
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.getRange('L:L').setNumberFormat('@');
  }
  return sheet;
}

function toValues(row) {
  var amount = Number(row.amount) || 0;
  // Spending is negative, income is positive, and a transfer between your own
  // accounts is zero, so a SUM over the column gives the net.
  var signed = row.type === 'expense' ? -amount : row.type === 'income' ? amount : 0;
  return [
    String(row.id),
    String(row.date),
    TYPE_LABELS[row.type] || TYPE_LABELS.expense,
    String(row.category || ''),
    String(row.account || ''),
    String(row.accountType || ''),
    String(row.toAccount || ''),
    amount,
    signed,
    String(row.description || ''),
    String(row.updatedAt || ''),
    // For a refund, the ID of the spending it gives back.
    String(row.refundOf || '')
  ];
}

function typeFromLabel(label) {
  var wanted = String(label).toLowerCase();
  if (wanted === 'income') return 'income';
  if (wanted === 'transfer') return 'transfer';
  return 'expense';
}

/** Maps each transaction ID to its row number in the sheet. */
function indexById(sheet) {
  var index = {};
  var last = sheet.getLastRow();
  if (last < 2) return index;
  var ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (ids[i][0] !== '') index[String(ids[i][0])] = i + 2;
  }
  return index;
}

function applyBatch(sheet, ops) {
  var index = indexById(sheet);
  var added = [];
  var addedAt = {};
  var removed = [];

  for (var i = 0; i < ops.length; i++) {
    var op = ops[i];
    if (op.op === 'upsert') {
      var id = String(op.row.id);
      var values = toValues(op.row);
      if (index[id]) {
        sheet.getRange(index[id], 1, 1, HEADERS.length).setValues([values]);
      } else if (addedAt[id] !== undefined) {
        added[addedAt[id]] = values;
      } else {
        addedAt[id] = added.length;
        added.push(values);
      }
    } else if (op.op === 'delete') {
      var gone = String(op.id);
      if (index[gone]) {
        removed.push(index[gone]);
        delete index[gone];
      } else if (addedAt[gone] !== undefined) {
        added[addedAt[gone]] = null;
        delete addedAt[gone];
      }
    }
  }

  // New rows go below the existing ones before any row is deleted, so the
  // row numbers collected above stay valid.
  var rows = added.filter(function (values) { return values !== null; });
  if (rows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
  }
  removed.sort(function (a, b) { return b - a; });
  for (var r = 0; r < removed.length; r++) sheet.deleteRow(removed[r]);
}

function replaceAll(sheet, rows) {
  var last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, HEADERS.length).clearContent();
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, HEADERS.length).setValues(rows.map(toValues));
  }
}

function readRows(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var range = sheet.getRange(2, 1, last - 1, HEADERS.length);
  var values = range.getValues();
  var shown = range.getDisplayValues();
  var zone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (v[0] === '') continue;
    var date = Object.prototype.toString.call(v[1]) === '[object Date]'
      ? Utilities.formatDate(v[1], zone, 'yyyy-MM-dd')
      : String(shown[i][1]).trim();
    rows.push({
      id: String(v[0]),
      date: date,
      type: typeFromLabel(v[2]),
      category: String(v[3]),
      account: String(v[4]),
      accountType: String(v[5]),
      toAccount: String(v[6]),
      amount: Math.abs(Number(v[7]) || 0),
      description: String(v[9]),
      updatedAt: String(v[10]),
      refundOf: String(v[11] === undefined || v[11] === null ? '' : v[11])
    });
  }
  return rows;
}
