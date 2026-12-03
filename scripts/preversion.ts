import { execSync } from "child_process";
import { execInherit, installLatestObsidianPackages } from "./utils";


installLatestObsidianPackages();
const didUpdate = execSync("git status --short").toString().trim().length > 0;
if (didUpdate) {
	execSync('git commit package.json package-lock.json -m "chore(release): upgrade obsdidian packages before releaese"')
	process.exit(1);
}
execInherit("npm test");
execInherit("npm run lint");
execInherit("npm run build");

