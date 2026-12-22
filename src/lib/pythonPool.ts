/**
 * Memory budget for Python subprocesses.
 *
 * Render's Starter plan has 512MB for Node and every Python child together.
 * Measured peak RSS: a full scan ~190MB, any yfinance command ~140MB, a
 * command that doesn't import yfinance ~50MB. Opening one stock used to start
 * three of them at once (~415MB), enough to get the service killed on its own.
 *
 * Each job declares its cost and waits, in order, until it fits the budget.
 */
export const COST = { scan: 190, yfinance: 145, light: 50 } as const;
const BUDGET_MB = Number(process.env.PYTHON_BUDGET_MB) || 250;

interface Pool { used: number; queue: { cost: number; start: () => void }[] }
// On globalThis because Next.js can bundle a module separately per route.
const g = globalThis as unknown as { __pythonPool?: Pool };
const pool: Pool = (g.__pythonPool ??= { used: 0, queue: [] });

function pump() {
  while (pool.queue.length) {
    const next = pool.queue[0];
    // Always let a job run when nothing else is, even if it exceeds the budget.
    if (pool.used > 0 && pool.used + next.cost > BUDGET_MB) return;
    pool.queue.shift();
    pool.used += next.cost;
    next.start();
  }
}

/** Run `job` once its memory cost fits; the slot is freed when it settles. */
export async function withPythonSlot<T>(cost: number, job: () => Promise<T>): Promise<T> {
  await new Promise<void>((start) => { pool.queue.push({ cost, start }); pump(); });
  try {
    return await job();
  } finally {
    pool.used -= cost;
    pump();
  }
}
