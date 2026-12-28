import { spawn } from "node:child_process";
import path from "node:path";
import { seedDemoFleet, DEMO_PASSWORD, DEMO_USERS } from "./demo-fixtures.mjs";

await seedDemoFleet();
console.log("Homologação isolada. Abrir http://127.0.0.1:3015/login");
for (const user of DEMO_USERS) console.log(user.username + " | " + DEMO_PASSWORD);
const child = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "3015"], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_MM_FROTA_EMULATOR: "1" },
});
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("error", (error) => { console.error(error); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 1; });
