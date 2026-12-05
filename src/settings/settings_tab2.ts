import { App, ButtonComponent, Component, debounce, ExtraButtonComponent, MarkdownRenderer, Modal, Platform, requireApiVersion, sanitizeHTMLToDom, Setting, type SettingDefinition, type SettingDefinitionControl, type SettingDefinitionGroup, type SettingDefinitionItem, SettingTab } from "obsidian"
import { DEFAULT_SETTINGS, EnvironmentSchema, validateTextMacros, type LatexSuitePluginSettings } from "./settings"
import { isNonEnglish, settings_translation, settings_translation_en } from "../i18n/i18n"
import { EditorState, type Extension } from "@codemirror/state"
import { EditorView, ViewUpdate } from "@codemirror/view"
import { parseSnippetVariables, parseSnippets } from "src/snippets/parse"
import { basicSetup } from "./ui/snippets_editor/extensions"
import LatexSuitePlugin from "src/main"
import { FileSuggest } from "./ui/file_suggest"
import * as v from "valibot"
import { EMPTY_SETTINGS } from "./empty_settings"
import { MappingSchema } from "src/editor_extensions/conceal_maps"


type Definition<K> = K extends keyof LatexSuitePluginSettings ? SettingDefinition<K> : never
type SnippetSettingDefinition = Definition<
	| "snippetsEnabled"
	| "snippets"
	| "loadSnippetsFromFile"
	| "snippetsFileLocation"
>;

type AdvancedSnippetSettingDefinition = Definition<
	| "snippetVariables"
	| "loadSnippetVariablesFromFile"
	| "snippetVariablesFileLocation"
	| "wordDelimiters"
	| "removeSnippetWhitespace"
	| "autoDelete$"
	| "suppressIMEWarning"
	| "suppressSnippetTriggerOnIME"
	| "forceMathLanguages"
	| "snippetDebug"
	| "textMacros"
>

type ConcealSettingDefinition = Definition<
	| "concealEnabled"
	| "concealRevealTimeout"
	| "concealMaps"
>

type ColorHighlightSettingDefinition = Definition<
	| "colorPairedBracketsEnabled"
	| "highlightCursorBracketsEnabled"
	| "highlightDollarEnabled"
>

type PopupPreviewSettingDefinition = Definition<
	| "mathPreviewEnabled"
	| "mathPreviewPositionIsAbove"
	| "mathPreviewCursor"
	| "mathPreviewBracketHighlighting"
	| "mathPreviewLivePreviewDisplay"
>

type AutofractionSettingDefinition = Definition<
	| "autofractionEnabled"
	| "autofractionSymbol"
	| "autofractionBreakingChars"
	| "autofractionExcludedEnvs"
	| "autofractionSpaceSymbols"
>

type MatrixShortcutsSettingDefinition = Definition<
	| "matrixShortcutsEnabled"
	| "matrixShortcutsEnvNames"
	| "matrixShortcutsMacroNames"
>

type TaboutSettingDefinition = Definition<
	| "taboutEnabled"
	| "taboutClosingSymbols"
	| "taboutExitEquationOnlyOnEOL"
>

type AutoEnlargeBracketsSettingDefinition = Definition<
	| "autoEnlargeBrackets"
	| "autoEnlargeBracketsTriggers"
	| "autoEnlargeBracketsSpace"
>

type VimSettingDefinition = Definition<
	| "vimEnabled"
	| "vimSelectMode"
	| "vimVisualMode"
	| "vimMatrixEnter"
>

type ExperimentalSettingDefinition = Definition<
	| "snippetRecursion"
	| "excalidrawSupportEnabled"
	| "logLevel"
	| "concealLogLevel"
	| "snippetIMEVersion"
	| "mathElementsClickable"
>
let language_switch = false;
let t = settings_translation;

export class LatexSuiteSettingsTab2 extends SettingTab {
	snippetsEditor: EditorView | null = null;
	snippetVariablesEditor: EditorView | null = null;
	concealMapEditor: EditorView | null = null;
	textMacrosEditor: EditorView | null = null;

	constructor(
		public app: App,
		public plugin: LatexSuitePlugin,
		public pageUpdater: () => void,
	) {
		super();
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const definitions: SettingDefinitionItem[] = [
			...this.getTopButtonDefinitions(),
			...this.getSnippetDefinitions(),
			...this.getConcealDefinitions(),
			...this.getColorHighlightBracketsDefinitions(),
			...this.getPopupPreviewDefinitions(),
			...this.getAutofractionDefinitions(),
			...this.getMatrixShortcutsDefinitions(),
			...this.getTaboutDefinitions(),
			...this.getAutoEnlargeBracketsDefinitions(),
			...this.getVimSettingDefinitions(),
			...this.getKeyMapDefinitions(),
			...this.getExperimentalDefinitions(),
			...this.getTranslationDefinitions(),
		]
		return definitions
	}
	
	getTopButtonDefinitions(): SettingDefinitionItem[] {
		const extraButtons: ((button: ExtraButtonComponent) => void)[] = this.githubExtraButtons();
		if (isNonEnglish) {
			extraButtons.push(
				(button) => {
					button.onClick(() => {
						language_switch = !language_switch;
						if (language_switch) {
							t = settings_translation_en;
						} else {
							t = settings_translation;
						}
						this.pageUpdater();
					}).setIcon("globe")
					.setTooltip(language_switch ? settings_translation("switch-to-default-language") : t("switch-to-english"));
				}
			)
		}

		return [{
			type: "group",
			// force a reload for this group
			heading: this.plugin.manifest.name + " ".repeat(+language_switch),
			extraButtons: extraButtons, 
		}]
	}

	getSnippetDefinitions(): SettingDefinitionItem[] {
		const snippets: SnippetSettingDefinition[] = [];
		snippets.push(
			{
				name: t("snippets.enabled.name"),
				desc: this.renderHtml( t("snippets.enabled.desc")),
				control: getToggleControl("snippetsEnabled"),
			},
			{
				name: t("snippets.snippets.name"),
				desc: this.renderHtml(t("snippets.snippets.desc")),
				render: (setting) => {
					this.snippetsEditor?.destroy()
					this.snippetsEditor = createSnippetsEditor(setting, this.plugin, {
						type: "snippets",
						validate: async (value) => {
							await parseSnippets(value, this.plugin.CMSettings.snippetVariables, "snippets.js", this.plugin.pluginSnippetApi);
						},
					});
				},
				visible: () => !this.plugin.settings.loadSnippetsFromFile,
			},
			{
				name: t("snippets.load-from-file.name"),
				desc: this.renderHtml(t("snippets.load-from-file.desc")),
				control: getToggleControl("loadSnippetsFromFile")
			},
			{
				name: t("snippets.file-path.name"),
				desc: this.renderHtml(t("snippets.file-path.desc")),
				render: (setting) => {
					this.fileSearch(setting, "snippetsFileLocation")
				},
				visible: () => this.plugin.settings.loadSnippetsFromFile,
			},
		);
		const advanced: AdvancedSnippetSettingDefinition[] = [
			{
				name: t("advanced-snippets.variables.name"),
				desc: this.renderHtml(t("advanced-snippets.variables.desc")),
				render: (setting) => {
					this.snippetVariablesEditor?.destroy()
					this.snippetVariablesEditor = createSnippetsEditor(setting, this.plugin, {
						type: "snippetVariables",
						validate: async (value) => {
							await parseSnippetVariables(value, "snippet-variables.js")
						},
					})
				},
				visible: () => !this.plugin.settings.loadSnippetVariablesFromFile
			},
			{
				name: t("advanced-snippets.load-variables-from-file.name"),
				desc: this.renderHtml(t("advanced-snippets.load-variables-from-file.desc")),
				control: getToggleControl("loadSnippetVariablesFromFile"),
			},
			{
				name: t("advanced-snippets.variables-file-path.name"),
				desc: this.renderHtml(t("advanced-snippets.variables-file-path.desc")),
				render: (setting) => {
					this.fileSearch(setting, "snippetVariablesFileLocation")
				},
				visible: () => this.plugin.settings.loadSnippetVariablesFromFile
			},
			{
				name: t("advanced-snippets.word-delimiters.name"),
				desc: this.renderHtml(t("advanced-snippets.word-delimiters.desc")),
				control: {
					type: "text",
					key: "wordDelimiters",
					defaultValue: DEFAULT_SETTINGS.wordDelimiters,
				}
			},
			{
				name: t("advanced-snippets.trailing-whitespace.name"),
				desc: this.renderHtml(t("advanced-snippets.trailing-whitespace.desc")),
				control: getToggleControl("removeSnippetWhitespace")
			},
			{
				name: t("advanced-snippets.auto-delete$.name"),
				desc: this.renderHtml(t("advanced-snippets.auto-delete$.desc")),
				control: getToggleControl("autoDelete$")
			},
			{
				name: t("advanced-snippets.suppress-IME-warning.name"),
				desc: this.renderHtml(t("advanced-snippets.suppress-IME-warning.desc")),
				control: getToggleControl("suppressIMEWarning"),
				visible: () => isIMESupported() && this.plugin.settings.suppressSnippetTriggerOnIME
			},
			{
				name: t("advanced-snippets.suppress-IME.name"),
				desc: this.renderHtml(t("advanced-snippets.suppress-IME.desc")),
				control: getToggleControl("suppressSnippetTriggerOnIME"),
			},
			{
				name: t("advanced-snippets.code-languages.name"),
				desc: this.renderHtml(t("advanced-snippets.code-languages.desc")),
				control: getTextControl("forceMathLanguages")
			},
			{
				name: t("advanced-snippets.snippet-debug-mode.name"),
				desc: this.renderHtml(t("advanced-snippets.snippet-debug-mode.desc")),
				control: {
					type: "dropdown",
					key: "snippetDebug",
					options: {
						off: t("advanced-snippets.snippet-debug-mode.options.off"),
						info: t("advanced-snippets.snippet-debug-mode.options.info"),
						verbose: t("advanced-snippets.snippet-debug-mode.options.verbose")
					},
					defaultValue: DEFAULT_SETTINGS.snippetDebug
				}
			},
			{
				name: t("advanced-snippets.text-macros.name"),
				desc: this.renderHtml(t("advanced-snippets.text-macros.desc")),
				render: (setting) => {
					this.textMacrosEditor?.destroy();
					this.textMacrosEditor = createSnippetsEditor(setting, this.plugin, {
						type: "textMacros",
						validate: async (value) => {
							const result = validateTextMacros(value);
							if (!result.success) {
								const message = result.issues.map(issue => issue.message)
								console.error("Text macro validation failed:", message.join("\n"));
								return message;
							}
						}
					})
				}
			},
		]
		const snippetGroup: SettingDefinitionGroup = {
			type: "group",
			items: snippets,
			heading: t("snippets.heading"),
			extraButtons: [
				...this.githubExtraButtons(),
				(c) => {
					c.setIcon("info")
						.onClick(() => {
							new QuickOverViewSnippetModal(this.app).open();
						})
						.setTooltip(t("tooltips.snippet-info"));
				},
			],
		};
		return [{
			type: "page",
			name: t("snippets.heading"),
			items: [snippetGroup, {
				type: "group",
				heading: t("advanced-snippets.heading"),
				items: advanced
			}],
		}]
	}
	
	githubExtraButtons(): ((button: ExtraButtonComponent) => void)[] {
		return [
			(c) => {
				c.setIcon("bug");
				c.setTooltip(t("tooltips.snippet-bug"));
				c.onClick(() => {
					const url =
						"https://github.com/artisticat1/obsidian-latex-suite/issues/new?template=bug_report.yml";
					window.open(url);
				});
			},
			(c) => {
				c.setIcon("help").setTooltip(t("tooltips.snippet-help")).onClick(() => {
					const url = "https://github.com/artisticat1/obsidian-latex-suite/discussions"
					window.open(url);
				})
			},
		]
	}

	getConcealDefinitions(): SettingDefinitionItem[] {
		const settings: ConcealSettingDefinition[] = [
			{
				name: t("conceal.enabled.name"),
				desc: this.renderHtml(t("conceal.enabled.desc")),
				control: getToggleControl("concealEnabled")
			},
			{
				name: t("conceal.reveal-delay.name"),
				desc: this.renderHtml(t("conceal.reveal-delay.desc")),
				control: {
					type: "number",
					key: "concealRevealTimeout",
					defaultValue: DEFAULT_SETTINGS.concealRevealTimeout,
					min: 0,
				},
			},
			{
				name: t("conceal.conceal-maps.name"),
				desc: this.renderHtml(t("conceal.conceal-maps.desc")),
				render: (setting) => {
					this.concealMapEditor?.destroy();
					this.concealMapEditor = createSnippetsEditor(setting, this.plugin, {
						type: "concealMaps",
						validate: async (value) => {
							const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), MappingSchema), value)
							if (parsed.success) {
								return
							}
							return parsed.issues.map(issue => issue.message)
						}
					})
				}
			}
		]
		return [{
			type: "page",
			name: t("conceal.heading"),
			items: settings,
		}]
	}

	getColorHighlightBracketsDefinitions(): SettingDefinitionItem[] {
		const settings: ColorHighlightSettingDefinition[] = [
			{
				name: t("highlight-brackets.color-brackets.name"),
				desc: this.renderHtml(t("highlight-brackets.color-brackets.desc")),
				control: getToggleControl("colorPairedBracketsEnabled")
			},
			{
				name: t("highlight-brackets.highlight-brackets.name"),
				desc: this.renderHtml(t("highlight-brackets.highlight-brackets.desc")),
				control: getToggleControl("highlightCursorBracketsEnabled")
			},
			{
				name: t("highlight-brackets.color-math.name"),
				desc: this.renderHtml(t("highlight-brackets.color-math.desc")),
				control: getToggleControl("highlightDollarEnabled")
			}
		]
		return [{
			type: "page",
			name: t("highlight-brackets.heading"),
			items: settings
		}]
	}

	getPopupPreviewDefinitions(): SettingDefinitionItem[] {
		const settings: PopupPreviewSettingDefinition[] = [
			{
				name: t("math-preview.enabled.name"),
				desc: this.renderHtml( t("math-preview.enabled.desc")),
				control: getToggleControl("mathPreviewEnabled")
			},
			{
				name: t("math-preview.position.name"),
				desc: this.renderHtml(t("math-preview.position.desc")),
				render: (setting) => {
					setting.addDropdown((dropdown) => dropdown
						.addOption("above", t("math-preview.position.options.above"))
						.addOption("below", t("math-preview.position.options.below"))
						.setValue(this.plugin.settings.mathPreviewPositionIsAbove ? "above" : "below")
						.onChange(async (value) => {
							this.plugin.settings.mathPreviewPositionIsAbove = value === "above";
							await this.plugin.saveSettings();
						})
					)
				}
			},
			{
				name: t("math-preview.cursor-symbol.name"),
				desc: this.renderHtml(t("math-preview.cursor-symbol.desc")),
				render: (setting) => {
					setting.addText(text => {
						text
							.setPlaceholder(DEFAULT_SETTINGS.mathPreviewCursor)
							.setValue(this.plugin.settings.mathPreviewCursor)
							.onChange(async (value) => {
								this.plugin.settings.mathPreviewCursor = value;
								await this.plugin.saveSettings();
							});
						const datalist = setting.controlEl.createEl("datalist", { attr: { id: "math-preview-cursor-list" } });
						["▶", "┃", "|", "\\_", "{\\mid}", "{\\triangle}"].forEach(s => datalist.createEl("option", { value: s }));
						text.inputEl.setAttribute("list", "math-preview-cursor-list");
						return text;
					});
				}
			},
			{
				name: t("math-preview.highlight-brackets.name"),
				desc: this.renderHtml(t("math-preview.highlight-brackets.desc")),
				control: getToggleControl("mathPreviewBracketHighlighting")
			},
			{
				name: t("math-preview.display-live-preview.name"),
				desc: this.renderHtml(t("math-preview.display-live-preview.desc")),
				control: getToggleControl("mathPreviewLivePreviewDisplay")
			}
		]
		return [{
			type: "page",
			name: t("math-preview.heading"),
			items: settings,
		}]
	}

	getAutofractionDefinitions(): SettingDefinitionItem[] {
		const settings: AutofractionSettingDefinition[] = [
			{
				name: t("auto-fraction.enabled.name"),
				desc: this.renderHtml(t("auto-fraction.enabled.desc")),
				control: getToggleControl("autofractionEnabled")
			},
			{
				name: t("auto-fraction.fraction-symbol.name"),
				desc: this.renderHtml( t("auto-fraction.fraction-symbol.desc")),
				render: (setting) => {
					setting.addText(text => {
						text
							.setPlaceholder(DEFAULT_SETTINGS.autofractionSymbol)
							.setValue(this.plugin.settings.autofractionSymbol)
							.onChange(async (value) => {
								this.plugin.settings.autofractionSymbol = value;

								await this.plugin.saveSettings();
							});

						const datalist = setting.controlEl.createEl("datalist", { attr: { id: "autofraction-symbol-list" } });
						["\\frac", "\\dfrac", "\\tfrac"].forEach(s => datalist.createEl("option", { value: s }));
						text.inputEl.setAttribute("list", "autofraction-symbol-list");
					});
				}
			},
			{
				name: t("auto-fraction.excluded-environments.name"),
				desc: this.renderHtml(t("auto-fraction.excluded-environments.desc")),
				control: {
					key: "autofractionExcludedEnvs",
					type: "textarea",
					defaultValue: DEFAULT_SETTINGS.autofractionExcludedEnvs,
					validate: (value) => {
						try {
							v.parse(EnvironmentSchema, value);
						} catch (e) {
							console.error(e)
							return "Invalid environment format. Error: " + (e as {message: string}).message;
						}
					}
				},
			},
			{
				name: t("auto-fraction.breaking-characters.name"),
				desc: this.renderHtml(t("auto-fraction.breaking-characters.desc")),
				control: {
					key: "autofractionBreakingChars",
					type: "text",
					defaultValue: DEFAULT_SETTINGS.autofractionBreakingChars
				}
			},
			{
				name: t("auto-fraction.space-symbols.name"),
				desc: this.renderHtml(t("auto-fraction.space-symbols.desc")),
				control: getTextControl("autofractionSpaceSymbols")
			}
		]

		return [{
			type: "page",
			name: t("auto-fraction.heading"),
			items: settings,
		}]
	}

	getMatrixShortcutsDefinitions(): SettingDefinitionItem[] {
		const settings: MatrixShortcutsSettingDefinition[] = [
			{
				name: t("matrix-shortcuts.enabled.name"),
				desc: this.renderHtml(t("matrix-shortcuts.enabled.desc")),
				control: getToggleControl("matrixShortcutsEnabled")
			},
			{
				name: t("matrix-shortcuts.environments.name"),
				desc: this.renderHtml(t("matrix-shortcuts.environments.desc")),
				control: {
					key: "matrixShortcutsEnvNames",
					type: "text",
					defaultValue: DEFAULT_SETTINGS.matrixShortcutsEnvNames
				}
			},
			{
				name: t("matrix-shortcuts.macros.name"),
				desc: this.renderHtml(t("matrix-shortcuts.macros.desc")),
				control: {
					key: "matrixShortcutsMacroNames",
					type: "text",
					defaultValue: DEFAULT_SETTINGS.matrixShortcutsMacroNames
				}
			}
		]
		return [{
			type: "page",
			name: t("matrix-shortcuts.heading"),
			items: settings,
		}]
	}

	getTaboutDefinitions(): SettingDefinitionItem[] {
		const settings: TaboutSettingDefinition[] = [
			{
				name: t("tabout.enabled.name"),
				desc: this.renderHtml(t("tabout.enabled.desc")),
				control: getToggleControl("taboutEnabled")
			},
			{
				name: t("tabout.closing-brackets.name"),
				desc: this.renderHtml(t("tabout.closing-brackets.desc")),
				control: {
					type: "text",
					key: "taboutClosingSymbols",
					defaultValue: DEFAULT_SETTINGS.taboutClosingSymbols
				}
			},
			{
				name: t("tabout.exit-EOL.name"),
				desc: this.renderHtml(t("tabout.exit-EOL.desc")),
				control: getToggleControl("taboutExitEquationOnlyOnEOL")
			}
		]
		return [{
			type: "page",
			name: t("tabout.heading"),
			items: settings
		}]
	}

	getAutoEnlargeBracketsDefinitions(): SettingDefinitionItem[] {
		const settings: AutoEnlargeBracketsSettingDefinition[] = [
			{
				name: t("auto-enlarge.enabled.name"),
				desc: this.renderHtml(t("auto-enlarge.enabled.desc")),
				control: getToggleControl("autoEnlargeBrackets")
			},
			{
				name: t("auto-enlarge.triggers.name"),
				desc: this.renderHtml(t("auto-enlarge.triggers.desc")),
				control: {
					type: "text",
					key: "autoEnlargeBracketsTriggers",
					defaultValue: DEFAULT_SETTINGS.autoEnlargeBracketsTriggers
				}
			},
			{
				name: t("auto-enlarge.space.name"),
				desc: this.renderHtml(t("auto-enlarge.space.desc")),
				control: getToggleControl("autoEnlargeBracketsSpace")
			}
		]
		return [{
			type: "page",
			name: t("auto-enlarge.heading"),
			items: settings,
		}]
	}

	getVimSettingDefinitions(): SettingDefinitionItem[] {
		const settings: VimSettingDefinition[] = [
			{
				name: t("vim.enabled.name"),
				desc: this.renderHtml(t("vim.enabled.desc")),
				control: getToggleControl("vimEnabled")
			},
			{
				name: t("vim.select-mode.name"),
				desc: this.renderHtml(t("vim.select-mode.desc")),
				control: getTextControl("vimSelectMode"),
			},
			{
				name: t("vim.visual-mode.name"),
				desc: this.renderHtml(t("vim.visual-mode.desc")),
				control: getTextControl("vimVisualMode"),
			},
			{
				name: t("vim.matrix-enter.name"),
				desc: this.renderHtml(t("vim.matrix-enter.desc")),
				control: getTextControl("vimMatrixEnter"),
			}
		]
		return [{
			type: "page",
			name: "Vim",
			items: settings,
		}]
	}

	getKeyMapDefinitions(): SettingDefinitionItem[] {
		// typescript doesn't infer correctly here so using broader definition.
		const settings: SettingDefinition[] = ([
			["snippet", "snippetsTrigger"],
			["next-tabstop", "snippetNextTabstopTrigger"],
			["prev-tabstop", "snippetPreviousTabstopTrigger"],
			["auto-fraction", "autofractionTrigger"],
			["matrix-newline", "matrixShortcutsNewlineTrigger"],
			["matrix-cell", "matrixShortcutsCellTrigger"],
			["matrix-exit", "matrixShortcutsExitTrigger"],
			["tabout", "taboutTrigger"],
			["reverse-tabout", "reverseTaboutTrigger"]
		] as const).map((keys) => ({
			name: t(`keymap.${keys[0]}`),
			control: {
				type: "text",
				key: keys[1],
				defaultValue: DEFAULT_SETTINGS[keys[1]],
		}}))
		
		return [{
			type: "page",
			name: t("keymap.heading.name"),
			desc: this.renderHtml(t("keymap.heading.desc")),
			items: [
				{
					name: " ",
					desc: this.renderHtml( t("keymap.desc")),
				},
				{
					type: "list",
					items: settings,
				},
			],
		}]
	}
	
	getExperimentalDefinitions(): SettingDefinitionItem[] {
		const settings: ExperimentalSettingDefinition[] = [
			{
				name: t("experimental.snippet-recursion.name"),
				desc: this.renderHtml( t("experimental.snippet-recursion.desc")),
				control: {
					type: "number",
					key: "snippetRecursion",
					defaultValue: DEFAULT_SETTINGS.snippetRecursion,
					min: 0,
				}
			},
			{
				name: t("experimental.excalidraw-enabled.name"),
				desc: this.renderHtml( t("experimental.excalidraw-enabled.desc")),
				control: getToggleControl("excalidrawSupportEnabled")
			},
			{
				name: t("experimental.log-level.name"),
				desc: this.renderHtml( t("experimental.log-level.desc")),
				control: {
					type: "dropdown",
					key: "logLevel",
					defaultValue: DEFAULT_SETTINGS.logLevel,
					options: {
						"off":  t("experimental.log-level.options.off"),
						"info":  t("experimental.log-level.options.info"),
						"verbose":  t("experimental.log-level.options.verbose"),
						"vverbose":  t("experimental.log-level.options.vverbose"),
					},
				}
			},
			{
				name: t("experimental.conceal-log-level.name"),
				desc: this.renderHtml( t("experimental.conceal-log-level.desc")),
				control: {
					type: "dropdown",
					key: "concealLogLevel",
					defaultValue: DEFAULT_SETTINGS.concealLogLevel,
					options: {
						"off":  t("experimental.conceal-log-level.options.off"),
						"verbose":  t("experimental.conceal-log-level.options.verbose"),
					},
				}
			},
			{
				name: t("experimental.snippet-IME-version.name"),
				desc: this.renderHtml( t("experimental.snippet-IME-version.desc")),
				control: getToggleControl("snippetIMEVersion")
			},
			{
				name: t("experimental.math-elements-clickable.name"),
				desc: this.renderHtml( t("experimental.math-elements-clickable.desc")),
				control: getToggleControl("mathElementsClickable")
			},
		]
		

		return [{
			type: "page",
			name: t("experimental.heading.name"),
			desc: this.renderHtml(t("experimental.heading.desc")),
			items: settings,
		}]
	}

	getTranslationDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: "group",
				items: [
					{
						name: t("translation.name"),
						desc: this.renderHtml(t("translation.desc")),
					},
				],
			},
		];
	}

	fileSearch(setting: Setting, key: "snippetsFileLocation" | "snippetVariablesFileLocation") {
		setting.addSearch((component) => {
			component
				.setPlaceholder(DEFAULT_SETTINGS[key])
				.setValue(this.plugin.settings[key])
				.onChange(debounce(
					async (value) => {
						if (value === "") {
							return;
						}
						this.plugin.settings[key] = value;
						await this.plugin.saveSettings(true);
					},
					7000,
					true,
				));

			let inputEl = component.inputEl;
			inputEl.addClass("latex-suite-location-input-el");
			new FileSuggest(this.app, inputEl);
		});
	}

	renderHtml(source: string) {
		if (!source.includes("<")) {
			return source;
		}
		return sanitizeHTMLToDom(source);
	}
}

export function createSnippetsEditor(
	snippetsSetting: Setting,
	plugin: LatexSuitePlugin,
	config: {
		type: "snippets" | "snippetVariables" | "concealMaps" | "textMacros";
		validate: (value: string) => Promise<void | string[]>;
	},
): EditorView {
	snippetsSetting.setClass("snippets-text-area");
	const customCSSWrapper = snippetsSetting.controlEl.createDiv(
		"snippets-editor-wrapper",
	);
	const snippetsFooter =
		snippetsSetting.controlEl.createDiv("snippets-footer");
	const validity = snippetsFooter.createDiv("snippets-editor-validity");

	const validityIndicator = new ExtraButtonComponent(validity);
	validityIndicator
		.setIcon("checkmark")
		.extraSettingsEl.addClass("snippets-editor-validity-indicator");

	const validityText = validity.createDiv("snippets-editor-validity-text");
	validityText.addClass("setting-item-description");

	function updateValidityIndicator(success: boolean, errorMessage?: string[]) {
		validityIndicator.setIcon(success ? "checkmark" : "cross");
		validityIndicator.extraSettingsEl.removeClass(
			success ? "invalid" : "valid",
		);
		validityIndicator.extraSettingsEl.addClass(
			success ? "valid" : "invalid",
		);
		validityText.replaceChildren();
		validityText.createDiv({
			text: success ? "Saved" : "Invalid syntax. Changes not saved",
		});
		if (!success && errorMessage) {
			errorMessage.forEach((msg) => {
				validityText.createDiv({
					text: msg,
				});
			});
		}
	}

	const extensions = [...basicSetup];
	const didSnippetFileUpdate = config.type === "snippets"	 || config.type === "snippetVariables";
	const debouncedValidityIndicator = debounce(async (state: EditorState) => {
		const snippets = state.doc.toString();
		let success = true;
		let errorMessage: string[] | undefined = undefined;

		try {
			errorMessage = await config.validate(snippets) ?? undefined;
			success = errorMessage === undefined || errorMessage.length === 0;
		} catch {
			success = false;
		}

		updateValidityIndicator(success, errorMessage);

		if (!success) return;

		plugin.settings[config.type] = snippets;
		await plugin.saveSettings(false, false, didSnippetFileUpdate);
	}, 500, true);

	const change = EditorView.updateListener.of(
		(v: ViewUpdate) =>
			void (async () => {
		if (v.docChanged) {
			debouncedValidityIndicator(v.state);
		}
			})(),
	);

	extensions.push(change);

	const snippetsEditor = createCMEditor(
		plugin.settings[config.type],
		extensions,
		customCSSWrapper,
	);

	const type = (() => {
		switch (config.type) {
			case "snippets":
				return t("editor-types.snippets");
			case "snippetVariables":
				return t("editor-types.snippetVariables");
			case "concealMaps":
				return t("editor-types.concealMaps");
			case "textMacros":
				return t("editor-types.textMacros");
		}
	})();

	const buttonsDiv = snippetsFooter.createDiv("snippets-editor-buttons");
	const reset = new ButtonComponent(buttonsDiv);
	reset
		.setIcon("switch")
		.setTooltip(t("tooltips.reset-to-defaults", { variable: type }))
		.onClick(async () => {
			new ConfirmationModal(
				plugin.app,
				t("confirmation.delete-custom", { variable: type }),
				(button) =>
					void buttonSetWarning(button)
					.setButtonText(t("tooltips.reset-to-defaults", { variable: type })),
				async () => {
					snippetsEditor.setState(
						EditorState.create({
							doc: DEFAULT_SETTINGS[config.type],
							extensions: extensions,
						}),
					);
					updateValidityIndicator(true);

					plugin.settings[config.type] =
						DEFAULT_SETTINGS[config.type];

					await plugin.saveSettings(false, didSnippetFileUpdate);
				},
			).open();
		});

	const remove = new ButtonComponent(buttonsDiv);
	remove
		.setIcon("trash")
		.setTooltip(t("tooltips.trash", { variable: type }))
		.onClick(async () => {
			new ConfirmationModal(
				plugin.app,
				t("confirmation.delete-custom", { variable: type }),
				(button) =>
					void buttonSetWarning(button)
					.setButtonText(t("tooltips.trash", { variable: type })),
				async () => {
					const value = EMPTY_SETTINGS[config.type];
					snippetsEditor.setState(
						EditorState.create({
							doc: value,
							extensions: extensions,
						}),
					);
					updateValidityIndicator(true);

					plugin.settings[config.type] = value;
					await plugin.saveSettings(false, didSnippetFileUpdate);
				},
			).open();
		});
	return snippetsEditor;
}

class QuickOverViewSnippetModal extends Modal {
	component: Component = new Component();
	constructor(app: App) {
		super(app);
	}
	
	async onOpen(): Promise<void>{
		await this.renderMarkdown(
`
# Quick Syntax Overview ([full docs](https://github.com/artisticat1/obsidian-latex-suite/blob/main/DOCS.md))
## Options
- A : Auto. Expand this snippet as soon as the trigger is typed. If omitted, Tab must be pressed to expand the snippet. (Unreliable on IME keyboards)
- t : Text mode. Only run snippet outside math
- m : Math mode. Only run snippet inside math. Shorthand for both M and n
- M : Block math mode. Only run snippet in \`$$ ... $$\` blocks
- n : Inline math mode. Only run snippet in \`$ ... $\` blocks
- r : [Regex](https://github.com/artisticat1/obsidian-latex-suite/blob/main/DOCS.md#regex-snippets). The trigger will be treated as a regular expression
- v : [Visual](https://github.com/artisticat1/obsidian-latex-suite/blob/main/DOCS.md#visual-snippets). Only run this snippet on a selection. (Trigger must be 1 char.)
- w : Word boundary. Only run this snippet when the trigger is preceded (and followed by) a word delimiter, such as ., ,, or -.
- c : Code mode. Only run this snippet inside a \`\`\`...\`\`\` block
- C : Inline code mode. Only run this snippet inside \`...\` blocks
- T : Math text mode. Only run in text macros such as \\text{}
- U : Skip undo. When an automatic snippet expands, pressing undo returns to the state before the trigger key was typed, instead of first removing the snippet and reinserting that key.

Insert tabstops for the cursor to jump to by writing \`$0\`, \`$1\`, etc or \`\${2:placeholder}\` in the replacement

all the options are:
~~~typescript
type snippet = {
  trigger: string | RegExp,
  replacement: string | BaseNode[] | (replacement, options) => string | false,
  options: string,
  priority?: number = 0,
  description?: string = "no description provided",
  flags?: string = "",
  triggerKey?: string = "",
  language?: string,
  excludedMacros?: Macro[],
  excludedEnvironments?: string[],
  includedMacros?: Macro[],
  includedPaths?: string[] | string,
  context?: (options) => boolean | ((options) => boolean)[],
}
~~~
`
		)
		this.component.load();
	}
	onClose(): void {
		this.component.unload();		
	}
	
	async renderMarkdown(body: string): Promise<void> {
		const div = this.contentEl.createDiv();
		if (requireApiVersion("1.3.5")) {
			await MarkdownRenderer.render(this.app, body, div, "", this.component)
		} else {
			await (
				// avoid wrong eslint error as it isn't depreciated for older versions.
				MarkdownRenderer as {
					renderMarkdown: (
						body: string,
						div: HTMLElement,
						context: string,
						component: Component,
					) => Promise<void>;
				}
			).renderMarkdown(body, div, "", this.component);
		}
	}
}

class ConfirmationModal extends Modal {

	constructor(app: App, body: string, buttonCallback: (button: ButtonComponent) => void, clickCallback: () => Promise<void>) {
		super(app);

		this.contentEl.addClass("latex-suite-confirmation-modal");
		this.contentEl.createEl("p", { text: body });


		new Setting(this.contentEl)
			.addButton(button => {
				buttonCallback(button);
				button.onClick(async () => {
					await clickCallback();
					this.close();
				});
			})
			.addButton(button => button
				.setButtonText(t("confirmation.cancel"))
				.onClick(() => this.close()));
	}
}

function createCMEditor(content: string, extensions: Extension[], node: HTMLElement) {
	const view = new EditorView({
		state: EditorState.create({ doc: content, extensions }),
		parent: node,
		// codemirror needs the root and thats different for popup windows.
		// and the ownerDocument of node can be in a shadowRoot with 1.13+ api thus root needs to be set separately.
		root: activeDocument,
	});

	return view;
}

/**
 * IME support is tricky, currently only a fix for mobile platform is provided, update later if needed.
 * @returns Whether IME keyboards are supported
 */
export function isIMESupported(): boolean {
	return Platform.isMobileApp
}
export function renderHtml(html: string) {
	if (!html.includes("</")) {
		return html;
	}
	return sanitizeHTMLToDom(html);
}

type toggles = keyof {
	[K in keyof LatexSuitePluginSettings as LatexSuitePluginSettings[K] extends boolean ? K : never]: unknown
};
type textSettings = keyof {
	[K in keyof LatexSuitePluginSettings as LatexSuitePluginSettings[K] extends string ? K : never]: unknown
};

function getToggleControl<T extends toggles>(key: T): SettingDefinitionControl<T>["control"] {
	return {
		type: "toggle",
		key,
		defaultValue: DEFAULT_SETTINGS[key],
	}
}
function getTextControl<T extends textSettings>(key: T): SettingDefinitionControl<T>["control"] {
	return {
		type: "text",
		key,
		defaultValue: DEFAULT_SETTINGS[key],
	}
}

export function buttonSetWarning(button: ButtonComponent): ButtonComponent {
	if (requireApiVersion("1.13.0")) {
		button.setDestructive().setCta();
	} else {
		const button2: { setWarning: () => void; } = button;
		button2.setWarning();
	}
	return button;
}
