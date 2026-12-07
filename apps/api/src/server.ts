import { buildApp } from "./app.js";
import { env, isPresentation } from "./env.js";

async function main() {
  const app = await buildApp();

  if (isPresentation) {
    // Safe, non-secret notice. No credentials, tokens, URLs or document data.
    app.log.warn(
      "Presentation Mode enabled: external object storage and real KYC uploads are disabled.",
    );
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, "error during shutdown");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  // Never let an async failure become a silent zombie process.
  process.on("unhandledRejection", (reason) => {
    app.log.error({ err: reason }, "unhandled promise rejection");
  });
  process.on("uncaughtException", (err) => {
    app.log.fatal({ err }, "uncaught exception — shutting down");
    void shutdown("uncaughtException");
  });

  try {
    await app.listen({ host: env.API_HOST, port: env.API_PORT });
    app.log.info(`API ready at ${env.API_PUBLIC_URL}`);
  } catch (err) {
    app.log.error({ err }, "failed to start server");
    process.exit(1);
  }
}

void main();
