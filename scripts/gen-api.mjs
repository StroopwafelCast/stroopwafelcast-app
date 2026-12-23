// Copies the server's OpenAPI document (its web/openapi.json, written by its `dotnet build`) into src/api and
// generates the types from it. Run: npm run gen:api [path to the server repo, default ../stroopwafelcast].
// Commit both files: CI builds without the server repo.
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

const root = new URL("..", import.meta.url).pathname
const server = resolve(root, process.argv[2] ?? "../stroopwafelcast")
const source = resolve(server, "web/openapi.json")
if (!existsSync(source)) {
  console.error(`No ${source}: give the server repo's folder (npm run gen:api <folder>).`)
  process.exit(1)
}
copyFileSync(source, resolve(root, "src/api/openapi.json"))
execFileSync("npx", ["openapi-typescript", "src/api/openapi.json", "-o", "src/api/schema.d.ts"], {
  cwd: root,
  stdio: "inherit",
})
