/* eslint-disable */
// Slide-level properties: layout, skipped flag, transition.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var report = {};
  var index = etchResolveIndex(
    etchHeal(args.slideIndex, args.fp, etchKeynoteFingerprints(doc)),
    args.slideIndex,
    report,
    'keynote_outline',
  );
  var slide = doc.slides[index - 1];

  etchGuardUnsaved(doc, args.force);

  var previous = {
    layout: String(slide.baseLayout.name()),
    skipped: Boolean(slide.skipped()),
    transition: slide.transitionProperties(),
  };

  var applied = [];

  if (args.layout !== undefined && args.layout !== null) {
    var names = doc.slideLayouts.name();
    var target = -1;
    for (var i = 0; i < names.length; i++) {
      if (String(names[i]) === args.layout) {
        target = i;
        break;
      }
    }
    if (target < 0) {
      var wanted = String(args.layout).toLowerCase();
      for (var j = 0; j < names.length; j++) {
        if (String(names[j]).toLowerCase() === wanted) {
          target = j;
          break;
        }
      }
    }
    if (target < 0) {
      etchFail('BAD_ARG', 'No slide layout with that name in this theme. Layout names are localised.', {
        requested: args.layout,
        available: names,
      });
    }
    slide.baseLayout = doc.slideLayouts[target];
    applied.push('layout');
  }

  if (args.layoutIndex !== undefined && args.layoutIndex !== null) {
    var count = doc.slideLayouts.length;
    if (args.layoutIndex < 1 || args.layoutIndex > count) {
      etchFail('BAD_ARG', 'Layout index out of range.', { requested: args.layoutIndex, available: count });
    }
    slide.baseLayout = doc.slideLayouts[args.layoutIndex - 1];
    applied.push('layout');
  }

  if (args.skipped !== undefined && args.skipped !== null) {
    slide.skipped = args.skipped;
    applied.push('skipped');
  }

  if (args.transition) {
    var record = {};
    if (args.transition.effect) record.transitionEffect = args.transition.effect;
    if (args.transition.duration !== undefined) record.transitionDuration = args.transition.duration;
    if (args.transition.delay !== undefined) record.transitionDelay = args.transition.delay;
    if (args.transition.automatic !== undefined) record.automaticTransition = args.transition.automatic;
    slide.transitionProperties = record;
    applied.push('transition');
  }

  if (applied.length === 0) {
    etchFail('BAD_ARG', 'Nothing to set: pass at least one of layout, layoutIndex, skipped or transition.');
  }

  var after = etchKeynoteSlideData(doc)[index - 1];

  return {
    docId: String(doc.id()),
    slideIndex: index,
    fp: after.fp,
    refHealed: Boolean(report.refHealed),
    previousIndex: report.previousIndex === undefined ? null : report.previousIndex,
    applied: applied,
    previous: previous,
    current: {
      layout: String(slide.baseLayout.name()),
      skipped: Boolean(slide.skipped()),
      transition: slide.transitionProperties(),
    },
  };
}
