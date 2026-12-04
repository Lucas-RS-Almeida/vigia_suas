export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
export function invariant(
  value: unknown,
  status: number,
  message: string,
): asserts value {
  if (!value) throw new AppError(status, message);
}
