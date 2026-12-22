import { type Tooltip, showTooltip, EditorView, ViewUpdate, tooltips, type Rect, type PluginValue, ViewPlugin } from "@codemirror/view";
import { StateField, EditorState, EditorSelection, StateEffect, Compartment, Prec } from "@codemirror/state";
import { renderMath, finishRenderMath, editorLivePreviewField } from "obsidian";
import { type Bounds, type CMBound, Context, getContextPlugin, MathMode } from "src/editor_context/context";
import { getLatexSuiteConfig } from "src/snippets/codemirror/config";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { cmDarkClass, cmLightClass, createElement, getTargetElementFromMouseEvent, getTargetHTMLElementFromMouseEvent, isNodeHtmlElement } from "./obsidian_utils";
import { isBoundMultiline } from "src/utils/editor_utils";
import { getMathBoundsPlugin } from "src/editor_context/mathbounds";
import type { LatexSuiteCMSettings } from "src/settings/settings";

type MathTooltip = {
	equation: string,
	bounds: Bounds,
	pos: number,
	tooltip: Tooltip,
	domObject: {
		dom: HTMLElement | null,
	}
}
const HIGHLIGHT_CLASS = "mjx-latex-suite-math-preview-highlight";
const CURSOR_CLASS = "mjx-latex-suite-cursor";
export const updateTooltipEffect = StateEffect.define<MathTooltip[]>();

const BLOCKQUOTE_NODE = "HyperMD-quote";
const BLOCKQUOTE_L1_NODE = "HyperMD-quote-1";
const CALLOUT_NODE = "HyperMD-callout";

function getParentDocumentCoords(view: EditorView, pos: number, above: boolean, dom: HTMLElement): Rect {
	const coords = view.coordsAtPos(pos);
	if (!coords) return view.dom.getBoundingClientRect();
	const frame = view.dom.win.frameElement;
	if (!frame) {
		const copyCoords = {
			left: coords.left,
			right: coords.right,
			top: coords.top,
			bottom: coords.bottom,
		};
		const domRect = activeDocument.body.getBoundingClientRect();
		const topRel = coords.top - domRect.top;
		const lineHeight = 6 * view.defaultLineHeight;
		if (above && topRel < lineHeight) {
			const cursorCoords = view.coordsAtPos(view.state.selection.main.head) ?? coords;
			const bodyRect = activeDocument.body.getBoundingClientRect();
			// addjust for outer padding/margin
			const domHeight = dom.scrollHeight + view.defaultLineHeight;
			// keep the tooltip as close to the cursor but not further than 6 lines or above the equation
			const newBottom = Math.clamp(cursorCoords.bottom - lineHeight, copyCoords.top,  bodyRect.top + domHeight);
			copyCoords.bottom = newBottom;
			copyCoords.top = newBottom;
		}
		return copyCoords;
	}

	const frameRect = frame.getBoundingClientRect();
	const scaleX = frame.clientWidth ? frameRect.width / frame.clientWidth : 1;
	const scaleY = frame.clientHeight ? frameRect.height / frame.clientHeight : 1;
	const frameLeft = frameRect.left + frame.clientLeft * scaleX;
	const frameTop = frameRect.top + frame.clientTop * scaleY;
	const frameBottom = frameRect.bottom - (frame.clientHeight - frame.clientTop - frame.clientHeight) * scaleY;
	// const coordTop = above ? Math.max(coords.top, 0) : coords.top < 0 ? frameRect.bottom : coords.top;
	const coordTop = Math.max(coords.top, 0) * scaleY;
	const coordBottom = Math.max(coords.bottom, 0) * scaleY;
	const top = frameTop + coordTop;
	const bottom = frameTop + coordBottom;

	const left = frameLeft + coords.left * scaleX;
	const right = frameLeft + coords.right * scaleX;
	// dont scroll down beyond the top and bottom of the frame goes to back top/bottom depending on above.
	if (above) {
		const above_top = coords.top < 0 || top > frameBottom ? frameTop : top;
		return {
			right,
			left,
			top: above_top,
			bottom: top,
		};
	} else {
		const below_top = coords.bottom < 0 || bottom > frameBottom ? frameBottom : bottom;
		return {
			right,
			left,
			top: below_top,
			bottom: below_top,
		}	
	}
}

export const cursorTooltipField = StateField.define<readonly MathTooltip[]>({
	create: () => [],

	update(tooltips, tr) {
		for (const effect of tr.effects) {
			if (effect.is(updateTooltipEffect)) return effect.value;
		}

		return tooltips;
	},

	provide: (f) => showTooltip.computeN([f], (state) => state.field(f).map(t=> t.tooltip)),
});
	
const findMatchingBrackets = (text: string, cursorPos: number, openBracket: string, closeBracket: string): {left: number, right: number} => {
	const aux = (text: string, start: number, openBracket: string, closeBracket: string, direction: -1 | 1): number => {
		let depth = 0;
		for (let i = start; i >= 0 && i < text.length; i += direction) {
			if (text[i] === openBracket) depth++;
			if (text[i] === closeBracket) {
				if (depth === 0) return i;
				depth--;
			}
		}
		return -1;
	};

	// If the cursor is right before a close bracket, that doesn't count to balancing the brackets.
	const leftStart = text[cursorPos] === closeBracket ? cursorPos - 1 : cursorPos;
	const left = aux(text, leftStart, closeBracket, openBracket, -1);
	const right = aux(text, cursorPos, openBracket, closeBracket, 1);
	return { left, right };
}

function getOuterDocument(view: EditorView) {
	const win = view.dom.win;
	const frame = win.frameElement
	return frame?.ownerDocument ?? win.document
}

class MathTooltipPlugin implements PluginValue {
	hasFocus: boolean;	
	prevFocus: boolean;
	view: EditorView;
	nextSelection: CMBound | null = null;
	constructor(view: EditorView, settings: LatexSuiteCMSettings) {
		this.prevFocus = view.hasFocus;
		this.hasFocus = view.hasFocus;
		this.view = view;
		if (settings.mathElementsClickable) {
			this.view.dom.addEventListener("mousedown", this.mousedown);
		}
	}
	mousedown = (event: MouseEvent) => {
		const eventTarget = getTargetElementFromMouseEvent(event);
		if (!eventTarget) return null;
		const eqn = eventTarget.matchParent(".MathJax");
		if (!eqn) return null;
		const view = this.view
		// use false as display math at the end of document
		// with no newline at the end in live preview
		// doesn't generate coords otherwise
		const posAtCoords = view.posAtCoords({x: event.clientX, y: event.clientY}, false);
		const boundPlugin = getMathBoundsPlugin(view);
		let eqnBounds;
		for (const bound of boundPlugin.mathBounds) {
			if (
				(posAtCoords === bound.outer_end ||
					posAtCoords === bound.outer_start) &&
				(bound.mode === MathMode.InlineMath ||
					bound.mode === MathMode.BlockMath)
			) {
				eqnBounds = bound;
				break;
			}
		}
		const state = view.state;
		eqnBounds = eqnBounds ?? boundPlugin.inMathBound(state, posAtCoords);
		if (!eqnBounds) return null;
		const offset = eqnBounds.mode === MathMode.InlineMath && state.sliceDoc(eqnBounds.inner_end, eqnBounds.inner_end + 2) === "{}" && state.sliceDoc(eqnBounds.inner_start - 2, eqnBounds.inner_start) === "{}" ? 2 : 0;
		const inner_end = eqnBounds.inner_end + offset;
		const inner_start = eqnBounds.inner_start - offset;
		const eqnWithDecorations = state.sliceDoc(inner_start, inner_end);
		const pos = clickCallback({target: eventTarget, event}, eqnWithDecorations, eqn);
		if (pos && !(pos + inner_start <= eqnBounds.inner_start || pos + inner_start >= eqnBounds.inner_end)) {
			this.nextSelection = {from: pos + inner_start, to: pos + inner_start};
		} else {
			// get the innermost closest element to the clicked element
			const innerElements = eventTarget.querySelectorAll("mjx-mi, mjx-mo, mjx-mn, mjx-mtext, mjx-sup, mjx-row")
			let minDistance = Infinity
			let minEl: Element | null = null;
			innerElements.forEach((el) => {
				const rect = el.getBoundingClientRect();
				const dx = Math.max(rect.left - event.clientX, rect.right - event.clientX);
				const dy = Math.max(rect.top - event.clientY, rect.bottom - event.clientY);
				const distance = Math.sqrt(dx * dx + dy*dy)
				if (distance < minDistance) {
					minDistance = distance;
					minEl = el;
				}
			})
			if (!minEl) return null;
			const pos = clickCallback({target: minEl, event}, eqnWithDecorations, eqn);
			if (pos && !(pos + inner_start <= eqnBounds.inner_start || pos + inner_start >= eqnBounds.inner_end)) {
				this.nextSelection = {from: pos + inner_start, to: pos + inner_start};
			}
		}
	}
	
	destroy(): void {
		this.view.dom.removeEventListener("mousedown", this.mousedown);
	}
	
	update(update: ViewUpdate) {
		const nextSelection = this.nextSelection
		if (nextSelection && update.selectionSet) {
			this.nextSelection = null;
			window.setTimeout(() => {
				update.view.dispatch({
					selection: {anchor: nextSelection.from, head: nextSelection.to},
				})
			}, 0);
		}

		this.prevFocus = this.hasFocus;
		this.hasFocus = update.view.hasFocus;
	}
}

const HIDE_ZINDEX = "-1";

const mathTooltipPlugin = ViewPlugin.fromClass(MathTooltipPlugin, {
	eventObservers: {
		drag: (event, view) => {
			const tooltip = view.state.field(cursorTooltipField)[0];
			if (!tooltip) return;
			const dom = tooltip.domObject.dom;
			if (!dom) return;
			const domRect = dom.getBoundingClientRect();
			const rect = {
				left: domRect.left * 0.9,
				top: domRect.top * 0.9,
				right: domRect.right * 1.1,
				bottom: domRect.bottom * 1.1,
			}
			const zIndex = dom.style.zIndex;
			if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) {
				if (zIndex === HIDE_ZINDEX) return;
				dom.setAttribute("data-dragging-z-index", zIndex);
				dom.style.setProperty("z-index", HIDE_ZINDEX);
			} else if (dom.getAttribute("data-dragging-z-index") !== null) {
				const dataZindex = dom.getAttribute("data-dragging-z-index")!;
				dom.style.setProperty("z-index", dataZindex);
			}
		}
	}
});

// update the tooltip by dispatching an updateTooltipEffect
export function handleMathTooltip(update: ViewUpdate) {
	const view = update.view;
	const {prevFocus, hasFocus} = view.plugin(mathTooltipPlugin)!;
	const shouldUpdate = update.docChanged || update.selectionSet || (hasFocus !== prevFocus)
	if (!shouldUpdate) return;
	const settings = getLatexSuiteConfig(update.state);
	
	// We don't need to update the tooltip every time the cursor moves. 
	// Only update when we leaf or enter a LaTeX block. High impact.
	const ctx = getContextPlugin(view);
	const eqnBounds = shouldShowTooltip(update.state, ctx);

	if (!eqnBounds || (prevFocus && !hasFocus)) {
		const currTooltips = update.state.field(cursorTooltipField);
		// a little optimization:
		// If the tooltip is not currently shown and there is no need to show it,
		// we don't dispatch an transaction.
		if (currTooltips.length > 0) {
			view.dispatch({
				effects: [updateTooltipEffect.of([]), tooltipCompartment.reconfigure([])],
			});
		}
		return;
	}

	/*
	* process when there is a need to show the tooltip: from here
	*/

	const eqn = update.state.sliceDoc(eqnBounds.inner_start, eqnBounds.inner_end);
	const pos = ctx.pos;

	const tree = syntaxTree(update.state);
	const cursor = tree.cursor();
	cursor.moveTo(pos, -1);
	let normalizedPos: number;
	if (cursor.name === "math_tag" && cursor.from < pos && cursor.to >= pos) {
		normalizedPos = cursor.from;
	} else {
		normalizedPos = pos
	}
	const eqnPos = normalizedPos - eqnBounds.inner_start;

	let eqnWithDecorations: string;
	let setPos: (pos: number) => void;
	// skip \{\} as thats not an argument to a macro
	const tempEscapedEqn = eqn.replaceAll(/\\[\\{}]/g, "\\R")
	const { left, right } = settings.mathPreviewBracketHighlighting && !ctx.mode.snippetlessEnv
		? findMatchingBrackets(tempEscapedEqn, eqnPos, "{", "}")
		: { left: -1, right: -1 };
	const mathPreviewCursor = !ctx.mode.snippetlessEnv && settings.mathPreviewCursor !== ""
		? ` \\class{${CURSOR_CLASS}}{}` + settings.mathPreviewCursor
		: "";

	if (right !== -1 && left !== -1) {
		const highlight_class_open = `\\class{${HIGHLIGHT_CLASS}}{`;
		// If the cursor is next to a bracket, move it inside the bracket pair
		// case when eqnPos === left
		const maxPosOrLeft = Math.max(left + 1, eqnPos);
		eqnWithDecorations =
			eqn.slice(0, left + 1) +
			highlight_class_open +
			eqn.slice(left + 1, maxPosOrLeft) +
			mathPreviewCursor +
			eqn.slice(maxPosOrLeft, right) +
			"}" +
			eqn.slice(right);
		setPos = (pos: number) => {
			let new_pos: number;
			if (pos <= left + 1) {
				new_pos = pos;
			} else if (pos <= maxPosOrLeft + highlight_class_open.length) {
				new_pos = Math.max(pos - highlight_class_open.length, left + 1);
			} else {
				new_pos = Math.max(pos - highlight_class_open.length - mathPreviewCursor.length, maxPosOrLeft);
			}
			view.focus()
			view.dispatch({
				selection: {
					head: new_pos + eqnBounds.inner_start,
					anchor: new_pos + eqnBounds.inner_start,
				}
			})
		}
	} else {
		eqnWithDecorations =
			eqn.slice(0, eqnPos) +
			mathPreviewCursor +
			eqn.slice(eqnPos);
		setPos = (pos: number) => {
			let new_pos: number;
			if (pos <= eqnPos) {
				new_pos = pos;
			} else if (pos < eqnPos + mathPreviewCursor.length) {
				new_pos = eqnPos;
			} else {
				new_pos = pos - mathPreviewCursor.length
			}
			const eqn_pos = new_pos + eqnBounds.inner_start;
			view.focus()
			view.dispatch({
				selection: {
					head: eqn_pos,
					anchor: eqn_pos,
				},
				scrollIntoView: true,
			})
		}
	}
	const oldTooltips = update.state.field(cursorTooltipField);
	// a little optimization: if the tooltip is currently shown and the equation with decorations is the same as the one in the tooltip, we don't need to update it.
	if (
		oldTooltips.length === 1 &&
		oldTooltips[0]!.equation === eqnWithDecorations &&
		oldTooltips[0]!.bounds.inner_start === eqnBounds.inner_start &&
		oldTooltips[0]!.bounds.inner_end === eqnBounds.inner_end
	) {
		return;
	}
	const isEqnMultiline = isBoundMultiline(view, eqnBounds);

	const above = settings.mathPreviewPositionIsAbove;
	const domObject: { dom: HTMLElement | null } = { dom: null };	
	const create: Tooltip["create"] = (view) => {
		const dom = createElement("div")
		domObject.dom = dom;
		dom.addClass("cm-tooltip-cursor");
		dom.addClass(above ? "cm-tooltip-above" : "cm-tooltip-below");
		// there is a plugin that can hide > in block math mode in the output.
		if (ctx.mode.blockMath) {
			// check if every newline is followed by the same amount of > as the line of the opening delimiters
			// if so hide them. A maximum  of 3 spaces can be at the beginning of the line before its not a block-quote.
			const blockQuoteCount = update.state.doc.lineAt(eqnBounds.inner_start).text.match(/^ {0,3}(>+)/)?.[1]!.length;
			if (blockQuoteCount) {
				const regex = new RegExp(`^ {0,3}>{${blockQuoteCount}}`, "gm");
				if (regex.test(eqn)) {
					eqnWithDecorations = eqnWithDecorations.replaceAll(regex, "");
				}
			}
		}
		let mount: ReturnType<Tooltip["create"]>["mount"] = () => {};
		let renderedEqn: HTMLElement;
		try {
			renderedEqn = renderMath(eqnWithDecorations, ctx.mode.inDisplayMath());
			if (settings.mathElementsClickable) {
				createClickCallback(renderedEqn, eqnWithDecorations, setPos);
			}
			const cursor = renderedEqn.querySelector(`.${CURSOR_CLASS}`)
			dom.appendChild(renderedEqn);
			mount = () =>
				window.requestAnimationFrame(() => {
					if (!cursor?.isConnected) return;
					const cRect = cursor.getBoundingClientRect();
					const rRect = renderedEqn.getBoundingClientRect();
					if (cRect.top > rRect.top  && cRect.bottom < rRect.bottom) return;
					const top =
						cRect.top - rRect.top - renderedEqn.clientHeight / 2;
					renderedEqn.scrollTop = top;
				});
			void finishRenderMath();
		} catch (e) {
			console.error("Error rendering math in tooltip:", e);
			dom.textContent = eqn
		}

		return {
			dom,
			mount,
			getCoords: (pos) => getParentDocumentCoords(view, pos, above, renderedEqn),
		};
	};

	let newTooltip: Tooltip;

	if (isEqnMultiline) {
		newTooltip = {
			pos: above ? eqnBounds.inner_start : eqnBounds.inner_end,
			above: above,
			strictSide: true,
			arrow: true,
			clip: false,
			create: create,
		};
	} else if (!isEqnMultiline && above) {
		newTooltip = {
			pos: eqnBounds.inner_start,
			above: true,
			strictSide: true,
			arrow: true,
			clip: false,
			create: create,
		};
	} else if (!isEqnMultiline && !above) {
		const endRange = EditorSelection.range(eqnBounds.inner_end, eqnBounds.inner_end);

		newTooltip = {
			pos: Math.max(
				eqnBounds.inner_start,
				// the beginning position of the visual line where eqnBounds.end is
				// located
				view.moveToLineBoundary(endRange, false).anchor,
			),
			above: false,
			strictSide: true,
			arrow: true,
			clip: false,
			create: create,
		};
	} else {
		// appease ts
		return;
	}
	const currTooltips = update.state.field(cursorTooltipField);
	const effects: StateEffect<unknown>[] = [
		updateTooltipEffect.of(
			[newTooltip].map((t) => ({
				equation: eqnWithDecorations,
				bounds: eqnBounds,
				pos: t.pos,
				tooltip: t,
				domObject,
			})),
		),
	];
	if (currTooltips.length === 0) {
		effects.push(tooltipCompartment.reconfigure(createTooltipConfig(getOuterDocument(view))));
	}

	view.dispatch({
		effects
	});
}

function clickCallback(
	{ target, event }: { target: Element; event: MouseEvent },
	eqnWithDecorations: string,
	eqn: Element,
): number | null {
	const { clientX } = event;
	const minEl = getMinDistanceElement(target, event);
	if (!minEl) return null;
	const firstTarget = event.button === 0 ? getLatexElement(minEl) : getLatexElement(target);
	if (!firstTarget) return null;
	for (
		let target: null | { element: Element; text: string } = firstTarget;
		target;
		target = target?.element.nextElementSibling
			? getLatexElement(target.element.nextElementSibling)
			: null
	) {
		const el = target.element;

		let identifier = target.text;
		const firstIdentifier = identifier;
		let occurrence = 1;
		// pseudo code: eqnWithDecorations.indexOf(identifier) + identifier.length
		for (
			let parentEl: Element | null = el;
			parentEl && eqn.contains(parentEl);
			parentEl = parentEl.parentElement
		) {
			let dataLatex: string | null
			if (parentEl !== el && (dataLatex = parentEl.getAttribute("data-latex"))?.trim() && parentEl.tagName.toUpperCase() !== "MJX-MROW") {
				while (true) {
					const counts: {pos: number, length: number}[] = []
					let count = 0;
					const eqn = dataLatex.replaceAll(/\\class{[A-Za-z-]+}\{\}|\\begin{[A-Za-z]+}/g, (match: string, pos: number) => {
						if (identifier.includes(match)) return match;
						counts.push({pos: pos - count, length: match.length + count})
						count += match.length
						return ""
					})
					let indexOf = stringIndexOfOccurrence(
						eqn,
						identifier,
						occurrence,
					);
					if (indexOf === null) {
						console.error(
							"Found parent element with data-latex, but the identifier is not found in DataLatex. identifier may not be present in the equation.",
							{
								identifier,
								occurrence,
								eqnWithDecorations,
								dataLatex,
								eqn,
							},
						);
						break;
					} 
					const filteredCount = counts.filter(obj => obj.pos < (indexOf as number))
					indexOf += filteredCount[filteredCount.length - 1]?.length ?? 0;
					identifier = dataLatex.slice(
						0,
						indexOf + identifier.length,
					);
					occurrence = 1;
					break;
				}
			}
			for (
				let prevSibling = parentEl.previousElementSibling;
				prevSibling;
				prevSibling = prevSibling.previousElementSibling
			) {
				const dataLatex = getContainingLatexData(prevSibling);
				if (!dataLatex) continue;
				occurrence += dataLatex.split(identifier).length - 1;
			}
		}
		const index = stringIndexOfOccurrence(
			eqnWithDecorations,
			identifier,
			occurrence,
		);
		if (index === null) {
			console.error("Could not find identifier in eqnWithDecorations", {
				identifier,
				occurrence,
				eqnWithDecorations,
			});
			continue;
		}
		const side =
			clientX <
			el.getBoundingClientRect().left +
				el.getBoundingClientRect().width / 2
				&& firstIdentifier === minEl.textContent
				? "left"
				: "right";
		const pos =
			index +
			identifier.length -
			(side === "left" ? firstIdentifier.length : 0);
		return pos;
	}
	return null;
}

function getLatexElement(element: Element): {element: Element, text: string} | null {
	const dataLatex = element.getAttribute("data-latex");
	if (dataLatex) {
		return { element, text: dataLatex };
	}
	const querySelector = element.querySelector("[data-latex]");
	if (querySelector) {
		const dataLatex = querySelector.getAttribute("data-latex")!;
		return { element: querySelector, text: dataLatex };
	}
	const textContent = element.textContent;
	for (let parent = element.parentElement; parent; parent = parent.parentElement) {
		const parentDataLatex = parent.getAttribute("data-latex");
		if (!parentDataLatex) continue;
		if (parentDataLatex.includes(textContent)) {
			const children = parent.querySelectorAll(":not(:has(*))");
			let occurrence = 1;
			for (const child of children) {
				if (child === element) break;
				const childText = child.textContent;
				const text = childText.length > 0 ? childText : child.className;
				occurrence += text.split(textContent).length - 1;
			}
			const to = stringIndexOfOccurrence(parentDataLatex, textContent, occurrence) ?? parentDataLatex.length
			return {element, text: parentDataLatex.slice(0,  to + textContent.length)};
		} else {
			break;
		}
	}

	const closestLatex = element.closest("[data-latex]");
	if (closestLatex) {
		const closestDataLatex = closestLatex.getAttribute("data-latex")!;
		return {element: closestLatex, text: closestDataLatex};
	}
	return null;
		
}

function getContainingLatexData(element: Element): string | null {
	const dataLatex = element.getAttribute("data-latex");
	if (dataLatex) return dataLatex;
	const childrenWithDataLatex = element.querySelectorAll("[data-latex]");
	const parentsSeen: Element[] = [];
	const dataLatexs: string[] = [];
	for (const child of childrenWithDataLatex) {
		if (parentsSeen.some((parent) => parent.contains(child))) continue;
		parentsSeen.push(child);
		const childDataLatex = child.getAttribute("data-latex")!;
		dataLatexs.push(childDataLatex);
	}
	return dataLatexs.length > 0 ? dataLatexs.join("") : null;
}

function getMinDistanceElement(target: Element, event: {clientX: number, clientY: number}, defaultElement: Element=target): Element | null {
	const {clientX, clientY} = event;
	const innerElements = target.querySelectorAll<HTMLElement>(":not(:has(*))")
	let minDistance = dist(defaultElement, {clientX, clientY})
	let minEl: Element | null = defaultElement;
	for (const el of innerElements.values()) {
		const distance = dist(el, {clientX, clientY});
		if (distance < minDistance) {
			minDistance = distance;
			minEl = el;
		}
	}
	return minEl;
}

function dist(el: Element, event: {clientX: number, clientY: number}) {
	const rect = el.getBoundingClientRect();
	const dx = Math.max(rect.left - event.clientX, rect.right - event.clientX);
	const dy = Math.max(rect.top - event.clientY, rect.bottom - event.clientY);
	const distance = Math.sqrt(dx * dx + dy*dy)
	return distance;
}

function createClickCallback(renderedEqn: HTMLElement, eqnWithDecorations: string, setPos: (pos: number) => void) {
	let previousHover: HTMLElement | null = null;
	const removeHighlight = () => previousHover?.removeClass(HIGHLIGHT_CLASS);
	renderedEqn.addEventListener("mouseover", (event) => {
		const eventTarget = getTargetHTMLElementFromMouseEvent(event);
		if (!eventTarget) return;
		removeHighlight();
		const target = getLatexElement(eventTarget)?.element;
		if (!target || !isNodeHtmlElement(target)) return;
		const minEl = getMinDistanceElement(eventTarget, event, target);
		if (!minEl || !isNodeHtmlElement(minEl)) return null;
		previousHover = minEl;
		minEl.addClass(HIGHLIGHT_CLASS);
		minEl.addEventListener("mouseleave", removeHighlight, { once: true });
	});
	let skip = false;
	renderedEqn.addEventListener("mouseleave", removeHighlight);
	function mousedown(event: MouseEvent) {
		skip = true;
		const eventTarget = getTargetElementFromMouseEvent(event);
		if (!eventTarget) return;
		const pos = clickCallback({event, target: eventTarget}, eqnWithDecorations, renderedEqn);
		if (pos !== null) {
			event.preventDefault();
			setPos(pos)
		}
	}
	renderedEqn.addEventListener("mousedown", mousedown);
	renderedEqn.addEventListener("pointerdown", mousedown)
	renderedEqn.addEventListener("click", (event) => {
		if (!skip) {
			mousedown(event)
		}
		skip = false;
	});
}

function stringIndexOfWithFilter(str: string, subStr: string, filter: (char: string) => boolean, position?: number): number | null {
	for (let j = position ?? 0; j < str.length; j++) {
		let temp_j = j;
		for (let i = 0; i < subStr.length && temp_j < str.length; i++) {
			if (str[temp_j] === subStr[i]) {
				temp_j++;
				if (i === subStr.length - 1) return temp_j - subStr.length;
			} else if (filter(str[temp_j]!)) {
				temp_j++;
				i--;
			} else if (filter(subStr[i]!)) {
				continue;
			} else {
				break;
			}
		}
	}
	return null;
}
// console.log(stringIndexOfWithFilter("\\lim\\limits_1", "\\limits", (char) => /s/.test(char)))
// console.log(stringIndexOfWithFilter("\\lim\\limits_{n \\to \\infty}", "\\limits_{n\\t", (char) => /s/.test(char)))

function stringIndexOfOccurrence(str: string, subStr: string, occurrence: number): number | null {
	let index = -1;
	for (let i = 0; i < occurrence; i++) {
		const nextIndex = stringIndexOfWithFilter(
			str,
			subStr,
			(char) => /\s/.test(char),
			index + 1,
		);
		if (nextIndex === null) return null;
		index = nextIndex;
	}
	return index;
}

function isWithinQuote(state: EditorState): boolean {
	const tree = syntaxTree(state);
	
	let node: SyntaxNode | null = tree.resolveInner(state.selection.main.head, 0);
	// when the cursor is at the start, end or at a whitespace, there's no parent to go to
	if (node && !node.name.includes(BLOCKQUOTE_NODE))
		node = node.parent;

	while (node?.name?.includes(BLOCKQUOTE_NODE)) {
		// only match when the callout is at the top level, otherwise math is rendered by obsidian
		if (node.name.includes(CALLOUT_NODE) && node.name.includes(BLOCKQUOTE_L1_NODE)) return true;

		node = node.prevSibling;
	}

	return false;
}

function shouldShowTooltip(state: EditorState, ctx: Context): Bounds | null {
	if (!ctx.mode.inMath()) return null;
	const settings = getLatexSuiteConfig(state);
	const isLivePreview = state.field(editorLivePreviewField);
	if (ctx.mode.blockMath && (isLivePreview && !isWithinQuote(state)) && !settings.mathPreviewLivePreviewDisplay) return null;

	const eqnBounds = ctx.getBounds();
	if (!eqnBounds) return null;

	// Don't render an empty equation
	const eqn = state.sliceDoc(eqnBounds.inner_start, eqnBounds.inner_end).trim();
	if (eqn === "") return null;

	return eqnBounds;
}

export const cursorTooltipBaseTheme = EditorView.baseTheme({
	".cm-tooltip.cm-tooltip-cursor": {
		backgroundColor: "var(--background-secondary)",
		color: "var(--text-normal)",
		border: "1px solid var(--background-modifier-border-hover)",
		padding: "4px 6px",
		borderRadius: "6px",
		fontSize: "var(--font-preferred-size)",
		"& .cm-tooltip-arrow:before": {
			borderTopColor: "var(--background-modifier-border-hover)",
			borderBottomColor: "var(--background-modifier-border-hover)",
		},
		"& .cm-tooltip-arrow:after": {
			borderTopColor: "var(--background-secondary)",
			borderBottomColor: "var(--background-secondary)",
		},
		"& p": {
			margin: "0px",
		},
		"& mjx-container": {
			padding: "2px !important",
		},
		
		// CM6 puts the top of the tooltip higher than what's viewable (negative top value),
		// so to compensate for this, we align the content to the bottom of the tooltip container,
		// and limit the height.
		"&.cm-tooltip-above": {
			display: "flex",
		},
		"&.cm-tooltip-above > .MathJax": {
			overflowY: "auto",
			scrollbarWidth: "none",
			// maxHeight: "80%",
			// display: "inline-block",
			// alignSelf: "flex-end",
		},
		"&.cm-tooltip-below > .MathJax": {
			overflowY: "auto",
			maxHeight: "90%",
			scrollbarWidth: "none",
		},
	},
	[`.${HIGHLIGHT_CLASS}`]: {
		backgroundColor: "var(--text-selection)",
	},
	[`${cmDarkClass} .cm-tooltip.cm-tooltip-cursor`]: {
		boxShadow: "0 1px 2px rgb(0 0 0 / 10%), 0 3.4px 6.7px rgb(0 0 0 / 15%), 0 0 30px rgb(0 0 0 / 27%)"
	},
	[`${cmLightClass} .cm-tooltip.cm-tooltip-cursor`]: {
		boxShadow: "0 1px 2px rgb(0 0 0 / 2.8%), 0 3.4px 6.7px rgb(0 0 0 / 4.2%), 0 5px 20px rgb(0 0 0 / 7%)",
	},
});


const createTooltipConfig = (doc: Document) => Prec.lowest(tooltips({
	position: "absolute",
	tooltipSpace() {
		const bodyRect = doc.body.getBoundingClientRect();
		return {
			bottom: bodyRect.bottom,
			left: bodyRect.left,
			right: bodyRect.right,
			top: bodyRect.top,
		}
	},
	parent: doc.body,
}));
// Due to #745, only install the workaround tooltip config
// for canvas and table when we use it, otherwise remove it.
const tooltipCompartment = new Compartment();


export const createMathTooltipExtension = (settings: LatexSuiteCMSettings) => [
	cursorTooltipField.extension,
	cursorTooltipBaseTheme,
	tooltipCompartment.of([]),
	mathTooltipPlugin.of(settings)
]
