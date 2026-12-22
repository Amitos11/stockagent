/** Runs once when the server starts. The brief timer runs only on Render, never on a dev machine. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.RENDER) {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
