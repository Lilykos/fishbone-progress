// The fake-react harnesses in the client tests mount no provider, so their
// useContext reads React's internal _currentValue off the context object
// (#310). One typed read for all of them: a non-object context, or one
// carrying no value, reads undefined — exactly what the old (c: any)
// inline reads produced via optional chaining.
export function contextCurrentValue(context: unknown): unknown {
  // The cast is the one place the harness touches React's context internals.
  if (typeof context !== "object" || context === null) return undefined;
  return (context as { _currentValue?: unknown })._currentValue;
}
