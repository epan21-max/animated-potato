"use client";

import { useEffect } from "react";
import { useSettingsStore } from "@/lib/settings/store";
import { CODE_FONTS } from "@/lib/settings/schema";

const CUSTOM_CSS_ID = "codepilot-custom-css";
const FONT_SIZE_CSS_ID = "codepilot-font-size";

/**
 * Applies the appearance settings to the document: CSS variables (accent,
 * sizes, fonts), data attributes (density, reduce motion) and the custom CSS
 * block. Runs after every change and after the persisted store rehydrates.
 */
export function SettingsApplier() {
  const appearance = useSettingsStore((s) => s.settings.appearance);
  const resolvedDark = useSettingsStore((s) => s.theme);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const style = root.style;
    const { accentColor, fontSize, codeFont, density, sidebarWidth, chatMaxWidth, reduceMotion, customCss } = appearance;

    style.setProperty("--accent", accentColor);
    style.setProperty("--accent-hover", `color-mix(in srgb, ${accentColor} 82%, ${resolvedDark === "dark" ? "white" : "black"})`);
    style.setProperty("--accent-soft", `color-mix(in srgb, ${accentColor} 14%, var(--bg-elevated))`);
    style.setProperty("--chat-font-size", `${fontSize}px`);
    const font = CODE_FONTS.find((f) => f.id === codeFont) ?? CODE_FONTS[0];
    style.setProperty("--code-font", font.stack);
    style.setProperty("--sidebar-width", `${sidebarWidth}px`);
    style.setProperty("--chat-max-width", `${chatMaxWidth}px`);
    root.dataset.density = density;
    root.dataset.reduceMotion = reduceMotion ? "true" : "false";

    let block = document.getElementById(CUSTOM_CSS_ID) as HTMLStyleElement | null;
    if (!block) {
      block = document.createElement("style");
      block.id = CUSTOM_CSS_ID;
      document.head.appendChild(block);
    }
    if (block.textContent !== customCss) block.textContent = customCss;

    // The message text and input follow the font size; the markdown stylesheet uses the variable too.
    let fontSizeBlock = document.getElementById(FONT_SIZE_CSS_ID) as HTMLStyleElement | null;
    if (!fontSizeBlock) {
      fontSizeBlock = document.createElement("style");
      fontSizeBlock.id = FONT_SIZE_CSS_ID;
      document.head.appendChild(fontSizeBlock);
    }
    const css = `.chat-text { font-size: var(--chat-font-size, 15px); line-height: 1.6; } .markdown-body { font-size: var(--chat-font-size, 15px); }`;
    if (fontSizeBlock.textContent !== css) fontSizeBlock.textContent = css;
  }, [appearance, resolvedDark]);

  return null;
}
