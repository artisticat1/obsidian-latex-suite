import { execSync } from "child_process";


function execInherit(command: string) {
	execSync(command, {stdio: "inherit"})
}

const tagOutput = execSync("git tag --sort=-version:refname ").toString().trim();
const tags = tagOutput.split("\n").filter(tag => /^\d+\.\d+\.\d+$/.test(tag));
const latestTag = tags[0];
execInherit("git push")
const upstream = process.env.GITHUB_UPSTREAM_REPO ?? "upstream"
execInherit(`git push ${upstream} ${latestTag}`)

