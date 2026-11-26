export class PipelineError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PipelineError";
    this.status = status;
  }
}
