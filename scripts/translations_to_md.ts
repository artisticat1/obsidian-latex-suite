import fs from "fs"
import path from "path";

const locale = process.argv[2] ?? "en";
const basePath = `src/i18n/locales/${locale}`;

const files = fs.readdirSync(basePath).filter((file) => file.endsWith(".json"));
for (const file of files) {
	const filePath = path.join(basePath, file);
	const data = fs.readFileSync(filePath, "utf-8");
	const jsonData = JSON.parse(data);
	const parsedData = parseKey(jsonData);
	const outputFilePath = path.join(basePath, file.replace(".json", ".md"));
	fs.writeFileSync(outputFilePath, parsedData);
}

type TranslationValue = string | RecursiveRecord;

interface RecursiveRecord {
    [key: string]: TranslationValue;
}

function parseKey(translation: RecursiveRecord, depth=1): string {
	const result: string[] = []
	for (const [key, value] of Object.entries(translation)) {
		if (typeof value === "object" && value !== null) {
			result.push(`${"#".repeat(depth)} key: ${key}`);
			result.push(parseKey(value, depth + 1));
		} else if (typeof value === "string") {
			result.push(
`${"#".repeat(depth)} key: ${key}
${value}
`
			)
		}
	}
	return result.join("\n");
}
