/* Stand-in for the `cloudflare:workers` module, which only exists inside workerd. */
export class DurableObject<Env> {
  constructor(
    protected ctx: unknown,
    protected env: Env,
  ) {}
}
