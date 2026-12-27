import { OpeningMoveOption, OpeningStep, OpeningVariant } from '../types/game';

function clampCoord(val: number): number {
  const rounded = Math.trunc(val);
  return Math.max(0, Math.min(6, rounded));
}

function sanitizeSteps(rawSteps: OpeningStep[]): OpeningStep[] {
  const boundedSteps = rawSteps.slice(0, 40);
  if (boundedSteps.length === 0) {
    throw new Error('Add at least 1 move or step.');
  }

  return boundedSteps.map((step) => {
    if (step.kind === 'any') {
      const sample = step.sampleNotation?.trim().slice(0, 24);
      return sample ? { kind: 'any', sampleNotation: sample } : { kind: 'any' };
    }

    const rawOptions: OpeningMoveOption[] =
      step.options && step.options.length > 0
        ? step.options
        : step.notation && step.from && step.to
        ? [{ notation: step.notation, from: step.from, to: step.to }]
        : [];

    if (rawOptions.length === 0) {
      throw new Error('Invalid move step.');
    }

    const cleanOptions: OpeningMoveOption[] = rawOptions.slice(0, 20).map((opt) => {
      const notation = opt.notation.trim().slice(0, 24);
      if (!notation) {
        throw new Error('Invalid move notation.');
      }
      return {
        notation,
        from: {
          row: clampCoord(opt.from.row),
          col: clampCoord(opt.from.col),
        },
        to: {
          row: clampCoord(opt.to.row),
          col: clampCoord(opt.to.col),
        },
      };
    });

    return {
      kind: 'move',
      notation: cleanOptions[0].notation,
      from: cleanOptions[0].from,
      to: cleanOptions[0].to,
      options: cleanOptions,
    };
  });
}

/**
 * Enforces firebase-blueprint.json bounds and strips undefined keys
 * before sending Opening documents to Firestore.
 */
export function sanitizeOpeningPayload(
  rawName: string,
  rawSteps: OpeningStep[],
  rawVariants?: OpeningVariant[]
): { name: string; steps: OpeningStep[]; variants?: OpeningVariant[] } {
  const name = rawName.trim().slice(0, 80);
  if (name.length < 2) {
    throw new Error('Opening name must be at least 2 characters.');
  }

  const steps = sanitizeSteps(rawSteps);

  if (rawVariants && rawVariants.length > 0) {
    const variants: OpeningVariant[] = rawVariants
      .slice(0, 16)
      .filter((v) => Array.isArray(v.steps) && v.steps.length > 0)
      .map((v) => ({ steps: sanitizeSteps(v.steps) }));
    if (variants.length > 0) {
      return { name, steps, variants };
    }
  }

  return { name, steps };
}
