import { globSync, readFileSync, writeFileSync } from "fs";
import path from "path";



let exit = false
for (const rawPath of globSync("src/**/*.ts")) {
	const file = path.resolve(rawPath)
	const dir = path.dirname(file)
	const content = readFileSync(file, "utf8");
	// @ts-ignore
	const pattern = /from\s*"(?<path>src\/[^"\n]*)"/g
	const newContent = content.replaceAll(pattern, (...args) => {
		const groups: {path: string} = args[args.length - 1];
		const oldPath = path.resolve(groups.path);
		const newPath = path.relative(dir, oldPath)
		exit = true
		return `from "${newPath}"`;
	})
	// if (exit) {
	// 	break;
	// } else {
	// 	continue
	// }
	writeFileSync(file, newContent);
}
