// Tiny transition-table state machine. Each dimension (lifecycle, custody, financial)
// is its own machine so they can never be conflated into one status field.

export class InvalidTransitionError extends Error {
  constructor(
    readonly machine: string,
    readonly from: string,
    readonly to: string,
  ) {
    super(`${machine}: transition ${from} → ${to} is not allowed`);
    this.name = "InvalidTransitionError";
  }
}

export type Machine<S extends string> = {
  name: string;
  transitions: Readonly<Record<S, readonly S[]>>;
  terminal: readonly S[];
  can(from: S, to: S): boolean;
  assert(from: S, to: S): void;
  next(from: S): readonly S[];
};

export function defineMachine<S extends string>(
  name: string,
  transitions: Record<S, readonly S[]>,
): Machine<S> {
  const terminal = (Object.keys(transitions) as S[]).filter((s) => transitions[s].length === 0);
  return {
    name,
    transitions,
    terminal,
    can: (from, to) => transitions[from]?.includes(to) ?? false,
    assert(from, to) {
      if (!this.can(from, to)) throw new InvalidTransitionError(name, from, to);
    },
    next: (from) => transitions[from] ?? [],
  };
}
