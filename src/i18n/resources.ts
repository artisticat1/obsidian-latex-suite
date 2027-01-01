import en_settings from "./locales/en/settings.json";
import zh_settings from "./locales/zh/settings.json";
import es_settings from "./locales/es/settings.json";
import ja_settings from "./locales/ja/settings.json";

const resources = {
	en: {
		settings: en_settings,
	},
	zh: {
		settings: zh_settings,
	},
	es: {
		settings: es_settings,
	},
	ja: {
		settings: ja_settings,
	},
} as const;

export default resources;
