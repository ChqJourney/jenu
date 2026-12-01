#!/usr/bin/env node
/**
 * 把 src-tauri/icons/icon-source.svg 渲染成 1024×1024 透明背景 PNG，
 * 之后执行 `npx tauri icon <输出.png>` 重新生成 src-tauri/icons/ 全套尺寸。
 *
 * 用法：node scripts/gen-app-icon.mjs [输出路径，默认 /tmp/app-icon-1024.png]
 */
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const OUT = process.argv[2] ?? "/tmp/app-icon-1024.png";
const SIZE = 1024;
const svg = await readFile(
  new URL("../src-tauri/icons/icon-source.svg", import.meta.url),
  "utf8"
);

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: SIZE, height: SIZE },
  deviceScaleFactor: 1,
});
await page.setContent(`<!DOCTYPE html><body style="margin:0">${svg}</body>`);
await page.screenshot({ path: OUT, omitBackground: true });
await browser.close();

console.log(`baked: ${OUT} (${SIZE}x${SIZE})`);
console.log(`next:  npx tauri icon "${OUT}"`);
