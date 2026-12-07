// Result: a value or an error, for failures that are expected (a broken save, a picture that won't decode, no network).

/** Like Rust's Result: check `ok` before reading `value`; the error is a value too, never thrown. */
export type Result<T, E = string> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

/** Call fn, turning a thrown exception into an error (for APIs that throw: JSON.parse, DataView, decoders). */
export function attempt<T>(fn: () => T): Result<T, string> {
  try { return ok(fn()); } catch (e) { return err(e instanceof Error ? e.message : String(e)); }
}

/** For a switch over a union that has handled every case: a new case becomes a type error here. */
export function assertNever(x: never): never {
  throw new Error('Unexpected value: ' + JSON.stringify(x));
}
