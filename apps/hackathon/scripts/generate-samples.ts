import { mkdir, writeFile } from "node:fs/promises";
import { demoPdf, demoSamples } from "../lib/demo-samples";

async function generate() {
  await mkdir("public/samples", { recursive: true });
  for (const [filename, lines] of Object.entries(demoSamples)) {
    await writeFile(`public/samples/${filename}`, await demoPdf(lines));
  }
}

generate().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
