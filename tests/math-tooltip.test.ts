import { ContextId, evalInObsidian } from "obsidian-integration-testing";
import { getTemporaryVault } from "obsidian-integration-testing/vitest-global-setup-plugin";
import { describe, beforeAll, it, expect, beforeEach } from "vitest";
import { closeAllTabs, FileContext } from "./setup";
import { createContextId } from "./setup";

async function ensureSettings() {
	await evalInObsidian({
		callback: async ({ lib: { plugin } }) => {
			plugin.settings.mathPreviewEnabled = true;
			plugin.settings.mathPreviewPositionIsAbove = false;
			plugin.settings.mathPreviewLivePreviewDisplay = true;
			plugin.settings.mathElementsClickable = true;
			await plugin.saveSettings();
		}
	})
}
declare module "obsidian-typings" {
	interface ElectronWindow {
		closeDevTools(): void;
	}
}

async function ensureContext(contextId: ContextId<PreviewContext>) {
	await createContextId(contextId);
	await evalInObsidian({
		contextId,
		callback: async ({ context, app, lib: { waitUntil } }) => {
			context.isVisible = async (element: Element, threshold: number = 0.1) => {
				return new Promise((resolve) => {
					new IntersectionObserver(
						(entries, observer) => {
							entries.forEach((e) => {
								resolve(e.isVisible);
								observer.disconnect();
							});
						},
						{ trackVisibility: true, threshold, delay: 100 },
					).observe(element);
				});
			};
			context.isFirstQueryVisible = async (query: () => ReturnType<typeof document.querySelectorAll>, threshold: number) => {
				let elements = query();
				if (elements.length === 0) {
					await waitUntil({
						predicate: () => {
							elements = query();
							return elements.length > 0;
						}
					})
				}
				return [elements.length, await context.isVisible(elements.item(0), threshold)]
			}
			const webContents = electron.remote.getCurrentWebContents();
			const debug = webContents.debugger;
			if (!debug.isAttached()) {
				debug.attach("1.3");
			}
			debug.sendCommand("Emulation.setFocusEmulationEnabled", {enabled: true})
			const leftSideBar = activeDocument.querySelector<HTMLElement>(".mod-sidedock.mod-left-split");
			if (!leftSideBar?.classList.contains("is-sidedock-collapsed")) {
				app.commands.executeCommandById("app:toggle-left-sidebar");
			}
			electronWindow.maximize();
			electronWindow.closeDevTools();
		},
	});
}
declare global {
	interface IntersectionObserverEntry {
		isVisible: boolean;
	}
	interface IntersectionObserverInit {
		trackVisibility?: boolean;
		delay?: number;
	}
}

interface PreviewContext extends FileContext {
	isVisible: (element: Element, threshold?: number) => Promise<boolean>;
	isFirstQueryVisible: (query: () => ReturnType<typeof document.querySelectorAll>, threshold: number) => Promise<[number, boolean]>
}

// Obsidian needs to be maximized for the math preview to be fully visible and IntersectionObserver to work properly.

describe("math preview", () => {
	getTemporaryVault();
	const contextId = new ContextId<PreviewContext>();
	beforeAll(async () => {
		await closeAllTabs();
		await ensureContext(contextId);
		await ensureSettings();	
	})
	beforeEach(async () => {
		await createContextId(contextId);
		await ensureContext(contextId);
	})
	
	it("should hide tooltip when dragging text over it", async () => {
		const result = await evalInObsidian({
			contextId,
			callback: async ({ lib: { view } ,context }) => {
				view.setDoc("");
				const isVisible = () =>
					context.isVisible(
						activeDocument.querySelector(
							"div.cm-tooltip-cursor.cm-tooltip",
						)!,
					);
				view.dispatch({
					changes: {
						from: 0,
						to: view.state.doc.length,
						insert: "$$\nE=mc^2\nE=mc^2\nE=mc^2\n$$\nsome text here\nand some more text\nand some more text\n and some more\n text here",
					},
					selection: {
						anchor: "$$\n".length,
						head: "$$\nE=mc^2\nE=mc^2\nE=".length
					}
				});
				const isVisibleBefore = await isVisible();
				const clickPos = "$$\nE=mc^2\nE=a".length;
				const clickCoord = view.coordsAtPos(clickPos)!;
				const mathTooltip = document.querySelector("div.cm-tooltip-cursor.cm-tooltip")!.getBoundingClientRect();
				const startX = (clickCoord.left + clickCoord.right) / 2;
				const startY =
					clickCoord.top + (clickCoord.bottom - clickCoord.top) / 2;
				const endX = (mathTooltip.left + mathTooltip.right) / 2;
				const endY = mathTooltip.bottom;
				const dataTransfer = new DataTransfer();
				const selectionText = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
				dataTransfer.setData("text/plain", selectionText);
				const dragTarget = view.contentDOM;
				dragTarget.dispatchEvent(new DragEvent("dragstart", {
					clientX: startX,
					clientY: startY,
					dataTransfer,
				}))
				async function dragMove(startY: number, endY: number, startX: number, endX: number) {
					const runs = 5;
					for (let i = 0; i <= runs; i++) {
						await nextFrame();
						const fraction = i / runs;
						const x = startX + fraction * (endX - startX);
						const y = startY + fraction * (endY - startY);
						dragTarget.dispatchEvent(new DragEvent("drag", {
							clientX: x,
							clientY: y,
							dataTransfer,
						}));
					}
					await nextFrame();
				}
				await dragMove(startY, endY, startX, endX);
				const isVisibleAfterFirstMove = await isVisible();
				await dragMove(endY, startY, endX, startX);
				const isVisibleAfterSecondMove = await isVisible();
				dragTarget.dispatchEvent(new DragEvent("dragend", {
					clientX: endX,
					clientY: endY,
					dataTransfer,
				}));
				await nextFrame();
				return [isVisibleBefore, isVisibleAfterFirstMove, isVisibleAfterSecondMove];
			},
		});
		expect(result).toEqual([true, false, true]);
	})

	it("should show tooltip fully in table", async () => {
		const result = await evalInObsidian({
			contextId,
			callback: async ({ lib: {view, plugin}, context }) => {
				plugin.settings.mathPreviewPositionIsAbove = true;
				await plugin.saveSettings();
				plugin.ensureEditorMode("preview");
				view.setDoc("|$E=mc^2$|$E=mc^2$|\n|---|---|\n|$E=mc^2$|$E=mc^2$|\n", "|$E=".length);
				await nextFrame();
				plugin.getActiveEditorView()?.focus();
				return await context.isFirstQueryVisible(() => activeWindow.document.querySelectorAll("div.cm-tooltip-cursor.cm-tooltip"), 1)
			},
		});
		expect(result).toEqual([1, true]);
	})

	it("should tooltip when equation not visible in live preview", async () => {
		const result = await evalInObsidian({
			contextId,
			callback: async ({ lib: {view, plugin} }) => {
				plugin.ensureEditorMode("preview");
				plugin.settings.mathPreviewLivePreviewDisplay = false;
				await plugin.saveSettings();
const markdown = `
> [!something]
> with
> some
> $%1math s$ and $$%1di\\text{$abc$}splay  Math$$ and text after
> > plus a normal quote inside the callout with
> > $$%1my math$$

> quote
> with
> > [!block] Title
> > and
> > some $$%0mmo  death$$ text
>
> > something
> > $$%0math$$

- $$%0abc$$
- > [!def] abc
  > some text
  > $$%0abc$$
`;
				const pattern = /%(?<tooltip>[01])/g;
				let index = 0;
				let offset = 0;
				const mathLocations: {pos: number, show_tooltip: boolean, className: string}[] = [];
				const source = markdown.replaceAll(pattern, (match: string, ...args) => {
					const groups: {tooltip: string} = args[args.length - 1]!
					const matchIndex: number = args[args.length - 3];
					const tooltip = groups.tooltip === "1" ? "tooltip" : "obsidian";
					const className = `mjx-latex-suite-mathpopup-testing-${tooltip}-${index++}`;
					const replacement = `\\class{${className}}`;
					const pos = matchIndex - offset;
					offset = offset - replacement.length + match.length;
					mathLocations.push({
						pos,
						show_tooltip: tooltip === "tooltip",
						className,
					})
					return replacement
				});
				view.setDoc(source);
				plugin.getActiveEditorView()?.focus();
				const results = [];
				for (const loc of mathLocations) {
					view.dispatch({
						selection: { head: loc.pos, anchor: loc.pos },
					})
					await nextFrame();
					const elements = activeDocument.querySelectorAll(`[class="${loc.className}"]`)
					if (elements.length !== 1) {
						results.push(loc.className)
					}
					const el = elements.item(0);
					const isTooltip = el.matchParent(".cm-tooltip.cm-tooltip-cursor") !== null;
					if (loc.show_tooltip !== isTooltip) {
						results.push(loc.className)
					}
				}
				return results
			},
		});
		expect(result).toStrictEqual([]);
	})

	it("should show tooltip fully in canvas", async () => {
		const result = await evalInObsidian({
			contextId,
			callback: async ({ lib: {waitUntil, plugin, createNote, pressKey}, context, app }) => {
				plugin.settings.mathPreviewPositionIsAbove = true;
				await plugin.saveSettings();
				context.file =
					app.vault.getFileByPath("canvas.canvas") ??
					await createNote({ path: "canvas.canvas", content: "" });
				await app.vault.modify(context.file, "");
				await context.leaf.openFile(context.file);
				const el = app.workspace.getActiveFileView()!.contentEl;
				const rect = el.getBoundingClientRect();
				const x = (rect.left + rect.right) / 2;
				const y = (rect.top + rect.bottom) / 2;
				const webContents = electron.remote.getCurrentWebContents();
				webContents.sendInputEvent({type: "mouseMove", x, y})	
				await nextFrame();
				webContents.sendInputEvent({type: "mouseDown", x, y, button: "left", clickCount: 2})
				await nextFrame();
				webContents.sendInputEvent({type: "mouseUp", x, y, button: "left", clickCount: 2})
				await nextFrame();
				await waitUntil({predicate: () => app.workspace.activeEditor?.editor?.cm !== undefined })
				const cView = app.workspace.activeEditor!.editor!.cm;
				const rows = 5;
				const large_matrix = "\\begin{pmatrix}" + Array(rows).fill(0).map(() => Array(rows).fill("0").join("&")).join("\\\\") + "\\end{pmatrix}";
				cView.focus();
				cView.setDoc(`|$${large_matrix}$|$E=mc^2$\n|---|---|\n|$E=mc^2$|$E=mc^2$|\n`, "|$\\begin{pmatrix}0&0&0".length);
				await nextFrame();
				const pos = `|$${large_matrix}$|$E=mc^2$`.length;
				cView.dispatch({
					changes: {
						from: pos,
						to: pos,
						insert: "|"
					}
				})
				await nextFrame();
				pressKey({
					key: "a"
				})
				await nextFrame();
				app.workspace.activeEditor!.editor!.activeCM!.focus();
				return await context.isFirstQueryVisible(() => activeWindow.document.querySelectorAll("div.cm-tooltip-cursor.cm-tooltip"), 1)
			},
		});
		expect(result).toEqual([1, true]);
	})	
	
	it.for(
		[
			{equation: "$$c+a%>+b$$", selector: () => activeDocument.querySelector("[data-latex=a]")},
			{equation: "$$\n\\begin{aligned}\na%>&=b+c\n\\end{aligned}$$", selector: () => activeDocument.querySelector("[data-latex=a]")},
			{equation: "$$\n\\begin{bmatrix}\na&b&c\n\\begin{bmatrix}\na&b%>&c\n\\end{bmatrix}\\end{bmatrix}\n$$", selector: () => activeDocument.querySelectorAll("[data-latex=b]").item(1)},
		])("should click correctly for $equation", async ({equation, selector}) => {
		const pos = equation.indexOf("%>")
		if (equation.lastIndexOf("%>") !== pos) {
				throw Error("too many cursors found in test string")
		}
		equation = equation.replace("%>", "");
		const result = await evalInObsidian({
			input: {equation, selector, pos},
			callback: async ({lib: { view, clickMouse, waitUntil }, equation, selector, pos}) => {
				view.setDoc(equation, pos);
				await nextFrame()
				await nextFrame()
				await waitUntil({
					predicate: () => !!selector()
				})
				const res = selector()
				if (!res) throw Error("element not found");
				const rect = res.getBoundingClientRect();
				const x = rect.left;
				const y = rect.top;
				clickMouse({
					x,
					y,
					button: "left",
				})
				await nextFrame()
				await nextFrame()
				await nextFrame()
				return view.state.selection.main.head;
			}
		})
		expect(result).toBe(pos)
	})
})
