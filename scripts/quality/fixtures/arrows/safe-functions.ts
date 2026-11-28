export const alreadyAnArrow = (value: number): number => value + 1;

export function useThis(this: { value: number }): number {
  return this.value;
}

export function* generateValues(): Generator<number> {
  yield 1;
}

export function overloaded(value: string): string;
export function overloaded(value: number): number;
export function overloaded(value: string | number): string | number {
  return value;
}

export class Service {
  constructor(readonly value: number) {}

  read(): number {
    return this.value;
  }

  overloaded(value: string): string;
  overloaded(value: number): number;
  overloaded(value: string | number): string | number {
    return value;
  }
}

export function constructible(): object {
  return {};
}

export const instance = new constructible();
