import type { OperandKind } from '../types';

import { choiceKind } from './choice';
import { dateKind, datetimeKind } from './date';
import { durationKind } from './duration';
import { numberKind } from './number';
import { textKind } from './text';
import { timeKind } from './time';

/** The built-in operand kinds (FLT-OPD-001), in help order. */
export const builtInKinds: readonly OperandKind[] = [
  textKind,
  numberKind,
  dateKind,
  datetimeKind,
  timeKind,
  durationKind,
  choiceKind,
] as OperandKind[];

export { choiceKind, choiceCode, choicesOf } from './choice';
export { condition, rangeNode } from './common';
export { dateKind, datetimeKind } from './date';
export { durationKind, formatDuration, parseDuration } from './duration';
export { formatNumber, isCanonicalNumber, numberKind, parseNumber } from './number';
export { periodKind, scalarKind } from './scalar-kind';
export type { PeriodKindOptions, ScalarKindOptions } from './scalar-kind';
export { matchText, matchTextAlternative, textKind } from './text';
export { formatTime, parseTime, timeBounds, timeKind } from './time';
