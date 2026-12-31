import { beforeAll, describe, expect, it } from "vitest";
import { ContextId, evalInObsidian } from "obsidian-integration-testing";
// import "obsidian-integration-testing/vitest/typings";
import { getTemporaryVault } from "obsidian-integration-testing/vitest-global-setup-plugin";
import { createContextId } from "./setup";


describe("matrix shortcuts", async () => {
	getTemporaryVault();
	const contextId = new ContextId()
	beforeAll(async () => {
		await createContextId(contextId)
	});
	
	it.for([
		["$$\\begin{align} %>%[ & ]%\\end{align}$$", "Tab"],
		["$$\\begin{align}\n1%>%[ & ]%\n\\end{align}$$", "Tab"],
		// tabout should only work if the () are inside and the cursor is inside
		["$$(\\begin{array}{}\n1%>%[ & ]%\n\\end{array})$$", "Tab"],
		["$$\\begin{array}{}\n(1%>)%<\n\\end{array}$$", "Tab"],
		["$$\\begin{array}{}\n1%>%[ & ]%()\n\\end{array}$$", "Tab"],
		["$$\\begin{align}1%>%[ \\\\  ]%\\end{align}$$", "Enter"],
		["$$\\begin{align}\n1%>%[ \\\\\n]%\n\\end{align}$$", "Enter"],
		["$$\\begin{align}\n&=20%>%[ \\\\\n&]%\n\\end{align}$$", "Enter"],
		["$$\\begin{align}\n&=20%>\n\\end{align}%<$$", "Shift-Enter"],
		["$$\\begin{align}\n&=20%>\\\\\n&=10+10%<\n\\end{align}$$", "Shift-Enter"],
	])("should $1 correctly for $0", async ([doc, key]) => {
		let cursorPos: number | null = null
		let expectedCursorPos: number | null = null
		let outputOffset = 0;
		let inputOffset = 0;
		const shiftKey = key.startsWith("Shift-");
		key = key.replace("Shift-", "")

		const pattern = /%>|%\[.*\]%|%</gs;
		const expected = doc.replaceAll(
		pattern,
			(match, currOffset: number) => {
				inputOffset += match.length
				outputOffset += match.length
				if (match === "%>") {
					cursorPos = currOffset - inputOffset + match.length
					return "";
				} else if (match === "%<") {
					expectedCursorPos = currOffset - outputOffset + match.length
					return "";
				} else {
					outputOffset -= match.length - 4
					return match.slice(2, -2);
				}
			},
		);
		if (cursorPos === null) {
			throw new Error("Cursor position not found in test case");
		}
		const content = doc.replaceAll(pattern, "");
		const result = await evalInObsidian({
			input: {content, cursorPos, key, shiftKey},
			callback: async ({lib, content, cursorPos, key, shiftKey}) => {
				const { view, pressKey } = lib;
				view.setDoc(content, cursorPos)
				pressKey({
					key: key,
					modifiers: shiftKey ? ["Shift"] : []
				})
				await nextFrame()
				const doc = view.state.doc.toString()	
				const pos = view.state.selection.main.head
				return {doc, pos}
			}
		})
		expect(result.doc).toBe(expected)
		if (expectedCursorPos !== null) {
			expect(result.pos).toBe(expectedCursorPos)
		}
	})
})
