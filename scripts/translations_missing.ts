import { globSync, readFileSync } from "fs";
import { readdir, readFile } from "fs/promises";
import path from "path";

const i18nFolder = "src/i18n/locales";
const enFolder = path.join(i18nFolder, "en");
const languageArgument = process.argv[2];

async function main() {
	const promises: Promise<void>[] = []
	let locales = await readdir(i18nFolder, {withFileTypes: true})
						.then(res => res.filter(dir => dir.isDirectory() && dir.name !== "en"))
	if (typeof languageArgument === "string" && locales.map(l => l.name).includes(languageArgument)) {
		locales = locales.filter((l) => l.name === languageArgument);
	} else if (typeof languageArgument === "string") {
		const localeNames = locales.map(l => `"${l.name}"`).join("\n")
		throw Error(`Language "${languageArgument}" not found out of languages: \n${localeNames}`);
	}
	for (const file of globSync(`${enFolder}/*.json`)) {
		console.log(`Checking ${file}...`);
		const filename = path.basename(file);
		const enFile = readFileSync(path.join(enFolder, filename), "utf-8");
		const enJson = JSON.parse(enFile);
		for (const locale of locales) {
			const localeFilePath = path.join(i18nFolder, locale.name, filename);

			promises.push(
				readFile(localeFilePath, "utf-8").then((file) => {
					const json = JSON.parse(file);
					const missingKeys = traverseKeys(enJson, json);
					if (missingKeys.length > 0) {
						console.log(`Missing keys in ${locale.name}/${filename}:`);
						for (const key of missingKeys) {
							console.log(`  ${key}`);
						}
					}
				}),
			);
		}
	}
	await Promise.all(promises);
}

interface RecursiveStringRecord {
	[key: string]: string | RecursiveStringRecord;
}

function traverseKeys(obj: RecursiveStringRecord, obj2: RecursiveStringRecord): string[] {
	const missingKeys: string[] = [];
	for (const key in obj) {
		if (typeof obj[key] === "string" && obj2[key] === undefined) {
			missingKeys.push(key);
		} else if (typeof obj[key] === "object") {
			const nestedMissingKeys = traverseKeys(obj[key] as RecursiveStringRecord, (obj2[key] ?? {}) as RecursiveStringRecord);
			missingKeys.push(...nestedMissingKeys.map(nestedKey => `${key}.${nestedKey}`));
		}
	}
	return missingKeys;
}

main();
