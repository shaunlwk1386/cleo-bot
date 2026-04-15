/**
 * Cleo — Google Sheet Initializer
 *
 * Extensions → Apps Script → paste → Run → initCleo
 *
 * Columns (B onwards, row 2 is the header, data starts at row 3):
 *   B  Status           C  Trip Date       D  Booking Ref
 *   E  Platform         F  Amount          G  Currency
 *   H  Pickup Location  I  Dropoff Location  J  Remarks
 *   K  Upload Date      L  Upload Time     M  Drive File URL
 *   N  Parser Confidence  O  Raw JSON      P  TG File ID
 *   Q  Domain
 */

function initCleo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let sheet = ss.getSheetByName('Transport');
  if (!sheet) {
    sheet = ss.insertSheet('Transport');
  }

  const headers = [
    'Status',
    'Trip Date',
    'Booking Ref',
    'Platform',
    'Amount',
    'Currency',
    'Pickup Location',
    'Dropoff Location',
    'Remarks',
    'Upload Date',
    'Upload Time',
    'Drive File URL',
    'Parser Confidence',
    'Raw JSON',
    'TG File ID',
    'Domain',
  ];

  // ── Header row ─────────────────────────────────────────────────────────────
  const headerRange = sheet.getRange(2, 2, 1, headers.length);
  headerRange.setValues([headers]);
  headerRange.setFontWeight('bold');
  headerRange.setBackground('#e8eaf6');
  headerRange.setFontColor('#1a237e');

  sheet.setFrozenRows(2);
  sheet.setFrozenColumns(1);

  // ── Column widths ──────────────────────────────────────────────────────────
  const widths = {
    2:  120,  // Status
    3:  100,  // Trip Date
    4:  160,  // Booking Ref
    5:  100,  // Platform
    6:  80,   // Amount
    7:  70,   // Currency
    8:  220,  // Pickup Location
    9:  220,  // Dropoff Location
    10: 200,  // Remarks
    11: 100,  // Upload Date
    12: 80,   // Upload Time
    13: 200,  // Drive File URL
    14: 60,   // Parser Confidence
    15: 60,   // Raw JSON
    16: 120,  // TG File ID
    17: 80,   // Domain
  };

  for (const [col, width] of Object.entries(widths)) {
    sheet.setColumnWidth(Number(col), width);
  }

  sheet.setColumnWidth(1, 30);  // Column A — left padding
  sheet.setRowHeight(1, 20);    // Row 1 — top padding

  // ── Status dropdown (B3:B1002) ─────────────────────────────────────────────
  const statusRange = sheet.getRange(3, 2, 1000, 1);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['un-submitted', 'submitted'], true)
    .setAllowInvalid(false)
    .build();
  statusRange.setDataValidation(rule);

  SpreadsheetApp.getUi().alert('Cleo sheet ready.');
}
