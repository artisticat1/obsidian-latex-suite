import { execSync } from "child_process";

export function execInherit(command: string) {
	execSync(command, { stdio: "inherit" });
}

export function installLatestObsidianPackages() {
	execSync(
		"npm install obsidian-integration-testing@latest eslint-plugin-obsidianmd@latest obsidian-typings@latest obsidian@latest --save",
		{ stdio: "inherit" },
	);
}
