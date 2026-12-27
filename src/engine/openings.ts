import { OpeningDefinition, OpeningMoveOption, OpeningStep } from '../types/game';

/**
 * Curated starter opening repertoire for Hisar 7x7 so players always have
 * tactical lines to study and drill alongside Admin-created Firestore openings.
 */
export const CURATED_STARTER_OPENINGS: OpeningDefinition[] = [
  {
    id: 'starter-central-guard',
    name: 'Central Guard System',
    isBuiltIn: true,
    description:
      'Claims the d-file early with both Guards and develops the Hoppers behind the central outpost.',
    createdAt: '2026-01-01T00:00:00.000Z',
    steps: [
      {
        kind: 'move',
        notation: 'Gd2-d3',
        from: { row: 5, col: 3 },
        to: { row: 4, col: 3 },
        options: [{ notation: 'Gd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'Gd6-d5',
        from: { row: 1, col: 3 },
        to: { row: 2, col: 3 },
        options: [{ notation: 'Gd6-d5', from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'Hc1-d2',
        from: { row: 6, col: 2 },
        to: { row: 5, col: 3 },
        options: [{ notation: 'Hc1-d2', from: { row: 6, col: 2 }, to: { row: 5, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'Hc7-d6',
        from: { row: 0, col: 2 },
        to: { row: 1, col: 3 },
        options: [{ notation: 'Hc7-d6', from: { row: 0, col: 2 }, to: { row: 1, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'Sc2-c3',
        from: { row: 5, col: 2 },
        to: { row: 4, col: 2 },
        options: [
          { notation: 'Sc2-c3', from: { row: 5, col: 2 }, to: { row: 4, col: 2 } },
          { notation: 'Se2-e3', from: { row: 5, col: 4 }, to: { row: 4, col: 4 } },
        ],
      },
    ],
  },
  {
    id: 'starter-dagger-strike',
    name: 'Kama Central Strike',
    isBuiltIn: true,
    description:
      'Opens the c2 diagonal immediately so White launches the Kama straight into the center on move 2.',
    createdAt: '2026-01-01T00:00:00.000Z',
    steps: [
      {
        kind: 'move',
        notation: 'Sc2-c3',
        from: { row: 5, col: 2 },
        to: { row: 4, col: 2 },
        options: [{ notation: 'Sc2-c3', from: { row: 5, col: 2 }, to: { row: 4, col: 2 } }],
      },
      {
        kind: 'any',
        sampleNotation: 'Se6-e5',
      },
      {
        kind: 'move',
        notation: 'Kb1-d3',
        from: { row: 6, col: 1 },
        to: { row: 4, col: 3 },
        options: [{ notation: 'Kb1-d3', from: { row: 6, col: 1 }, to: { row: 4, col: 3 } }],
      },
      {
        kind: 'any',
        sampleNotation: 'Gd6-d5',
      },
      {
        kind: 'move',
        notation: 'Se2-e3',
        from: { row: 5, col: 4 },
        to: { row: 4, col: 4 },
        options: [{ notation: 'Se2-e3', from: { row: 5, col: 4 }, to: { row: 4, col: 4 } }],
      },
    ],
  },
  {
    id: 'starter-royal-shield',
    name: 'Royal Shield Counter',
    isBuiltIn: true,
    description:
      'Sharp symmetrical setup pairing central Kama outposts with Hopper reinforcement.',
    createdAt: '2026-01-01T00:00:00.000Z',
    steps: [
      {
        kind: 'move',
        notation: 'Se2-e3',
        from: { row: 5, col: 4 },
        to: { row: 4, col: 4 },
        options: [{ notation: 'Se2-e3', from: { row: 5, col: 4 }, to: { row: 4, col: 4 } }],
      },
      {
        kind: 'move',
        notation: 'Sc6-c5',
        from: { row: 1, col: 2 },
        to: { row: 2, col: 2 },
        options: [{ notation: 'Sc6-c5', from: { row: 1, col: 2 }, to: { row: 2, col: 2 } }],
      },
      {
        kind: 'move',
        notation: 'Kf1-d3',
        from: { row: 6, col: 5 },
        to: { row: 4, col: 3 },
        options: [{ notation: 'Kf1-d3', from: { row: 6, col: 5 }, to: { row: 4, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'Kb7-d5',
        from: { row: 0, col: 1 },
        to: { row: 2, col: 3 },
        options: [{ notation: 'Kb7-d5', from: { row: 0, col: 1 }, to: { row: 2, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'He1-e2',
        from: { row: 6, col: 4 },
        to: { row: 5, col: 4 },
        options: [{ notation: 'He1-e2', from: { row: 6, col: 4 }, to: { row: 5, col: 4 } }],
      },
    ],
  },
  {
    id: 'starter-artillery-corridor',
    name: 'Gunner File Lift',
    isBuiltIn: true,
    description:
      'Advances a wing Scout to lift the heavy Gunner onto the second rank for flexible lateral pressure.',
    createdAt: '2026-01-01T00:00:00.000Z',
    steps: [
      {
        kind: 'move',
        notation: 'Sa2-a3',
        from: { row: 5, col: 0 },
        to: { row: 4, col: 0 },
        options: [{ notation: 'Sa2-a3', from: { row: 5, col: 0 }, to: { row: 4, col: 0 } }],
      },
      {
        kind: 'any',
        sampleNotation: 'Sg6-g5',
      },
      {
        kind: 'move',
        notation: 'Gna1-a2',
        from: { row: 6, col: 0 },
        to: { row: 5, col: 0 },
        options: [{ notation: 'Gna1-a2', from: { row: 6, col: 0 }, to: { row: 5, col: 0 } }],
      },
      {
        kind: 'any',
        sampleNotation: 'Gd6-d5',
      },
      {
        kind: 'move',
        notation: 'Gd2-d3',
        from: { row: 5, col: 3 },
        to: { row: 4, col: 3 },
        options: [{ notation: 'Gd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }],
      },
    ],
  },
  {
    id: 'starter-twin-wings',
    name: 'Flank Vanguard Formation',
    isBuiltIn: true,
    description:
      'Controls the b- and f-wing lanes early before anchoring the center with the Guard.',
    createdAt: '2026-01-01T00:00:00.000Z',
    steps: [
      {
        kind: 'move',
        notation: 'Sb2-b3',
        from: { row: 5, col: 1 },
        to: { row: 4, col: 1 },
        options: [
          { notation: 'Sb2-b3', from: { row: 5, col: 1 }, to: { row: 4, col: 1 } },
          { notation: 'Sf2-f3', from: { row: 5, col: 5 }, to: { row: 4, col: 5 } },
        ],
      },
      {
        kind: 'move',
        notation: 'Sb6-b5',
        from: { row: 1, col: 1 },
        to: { row: 2, col: 1 },
        options: [
          { notation: 'Sb6-b5', from: { row: 1, col: 1 }, to: { row: 2, col: 1 } },
          { notation: 'Sf6-f5', from: { row: 1, col: 5 }, to: { row: 2, col: 5 } },
        ],
      },
      {
        kind: 'move',
        notation: 'Gd2-d3',
        from: { row: 5, col: 3 },
        to: { row: 4, col: 3 },
        options: [{ notation: 'Gd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }],
      },
      {
        kind: 'move',
        notation: 'Gd6-d5',
        from: { row: 1, col: 3 },
        to: { row: 2, col: 3 },
        options: [{ notation: 'Gd6-d5', from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }],
      },
    ],
  },
];

export function getStepOptions(step: OpeningStep): OpeningMoveOption[] {
  if (step.kind === 'any') return [];
  if (step.options && step.options.length > 0) return step.options;
  if (step.from && step.to && step.notation) {
    return [{ notation: step.notation, from: step.from, to: step.to }];
  }
  return [];
}

export function formatOpeningStepLabel(step: OpeningStep): string {
  if (step.kind === 'any') {
    return step.sampleNotation ? `Any (${step.sampleNotation})` : 'Any Move (*)';
  }
  const opts = getStepOptions(step);
  return opts.map((o) => o.notation).join(' / ');
}
