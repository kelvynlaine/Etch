/* eslint-disable */
// List open documents for one app. Metadata only — never content.

function main(args) {
  var bundleId = args.bundleId;
  if (!etchIsRunning(bundleId)) return { running: false, documents: [] };
  return { running: true, documents: etchListDocs(etchApp(bundleId)) };
}
