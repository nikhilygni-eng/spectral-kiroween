// Judge-release server launcher (authored by Claude). It starts the Spectral server with native ngspice
// and serves the built app. Vision recognition can never switch on here: both key variables are
// removed from the environment before the server starts, even if your shell sets them.
import { spawn } from "node:child_process";

const env = { ...process.env };
delete env.SPECTRAL_VISION_API_KEY;
delete env.ANTHROPIC_API_KEY;
env.SPECTRAL_STATIC_FILE ??= "prototype/dist/index.html";
env.NGSPICE_BIN ??= "ngspice";
const child = spawn(process.execPath, ["--import", "tsx", "recognition/server/server.ts"], { env, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
