/* eslint-disable */
// Liveness ping. The cheapest question you can ask an iWork app that still
// requires it to service an Apple Event.
//
// Runs under a very short deadline: if the app has a modal panel up, this call
// blocks forever and the runner kills the process. That kill IS the signal.

function main(args) {
  var bundleId = args.bundleId;
  if (!etchIsRunning(bundleId)) {
    return { running: false, responsive: false, documents: 0, version: null };
  }
  var app = etchApp(bundleId);
  var version = null;
  try {
    version = String(app.version());
  } catch (e) {
    /* not fatal */
  }
  return {
    running: true,
    responsive: true,
    documents: app.documents.length,
    version: version,
  };
}
