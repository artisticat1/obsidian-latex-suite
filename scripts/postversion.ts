import { execSync } from "child_process";


function execInherit(command: string) {
	execSync(command, {stdio: "inherit"})
}

const upstream = process.env.GITHUB_UPSTREAM_REPO ?? "upstream"
const targetVersion = process.env.npm_package_version;
if (!targetVersion) {
	throw new Error("npm_package_version is not set");
}
execInherit(`git push ${upstream} HEAD~1:main`)
execInherit(`git push ${upstream} ${targetVersion}`)

