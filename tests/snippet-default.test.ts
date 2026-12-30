import { beforeAll, describe, expect, it } from "vitest";
import { ContextId, evalInObsidian, registerLibResolver } from "obsidian-integration-testing";
import type TestPlugin from "./main";
import { Editor, type MarkdownView, type TFile } from "obsidian";
import { type EditorView } from "@codemirror/view";
import { getTemporaryVault } from "obsidian-integration-testing/vitest-global-setup-plugin";
import { createContextId, FileContext } from "./setup";

declare module "obsidian-integration-testing" {
	interface Lib {
		plugin: TestPlugin;
		mdView: MarkdownView;
		view: EditorView;
		editor: Editor;
	}
}


describe("default snippets", () => {
	getTemporaryVault();
	const contextId = new ContextId<FileContext>();
	registerLibResolver(() => window.__latex_suite_test_library)
	beforeAll(async () => {
		await createContextId(contextId);
		await evalInObsidian({
			contextId,
			callback: async ({ lib: {plugin} }) => {
				const snippets = plugin.test.DEFAULT_SETTINGS.snippets;
				plugin.settings.snippets = snippets;
				plugin.settings.loadSnippetsFromFile = false;
				// speed up the test by disabling math preview and conceal.
				plugin.settings.mathPreviewEnabled = false;
				plugin.settings.concealEnabled = false;
				await plugin.saveSettings(true, true);
			},
		});
		registerLibResolver(() => window.__latex_suite_test_library)
	});

	it.for([
		["xii", "x_{i}"],
		["xij", "\\xi j"],
		["pmat", "\\begin{pmatrix}\n\n\\end{pmatrix}"],
		["cee", "\\ce{  }"],
	])(
		"should $0 expand to $1",
		{timeout: 20_000},
		async ([snippet_typing, expected_result]) => {
			const result = await evalInObsidian({
				contextId,
				input: {snippet_typing},
				callback: async ({ lib: { view, pressKey }, snippet_typing }) => {
					view.setDoc("$$ $$", "$$".length)
					async function typeIntoEditor(source: string) {
						for (const char of source) {
							pressKey({key: char});
							await nextFrame()
						}
					}
					await typeIntoEditor(snippet_typing)
					return view.state.doc.toString().slice(2,-3)
				},
			});
			expect(result).toBe(expected_result);
	});
});
