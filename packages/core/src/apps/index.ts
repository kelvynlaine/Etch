/**
 * Operation registration.
 *
 * Importing a module here is what puts its operations in the registry. Order is
 * irrelevant; ids must be unique (defineOperation enforces it).
 */

import './shared/ops/documents.ts';
import './shared/ops/export.ts';

import './keynote/ops/locate.ts';
import './keynote/ops/mutate.ts';

import './pages/ops/locate.ts';
import './pages/ops/mutate.ts';

import './numbers/ops/locate.ts';
import './numbers/ops/mutate.ts';

export {};
