/// <reference types="node" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import html from "../index.html?raw";
import { stubStorage } from "./prefsTestStorage.ts";
import {
  DEFAULT_THEME,
  loadTheme,
  pairOf,
  sideOf,
  DEFAULT_PAIR,
  saveTheme,
  themeOf,
  THEMES,
} from "./theme.ts";

// A localStorage for the page start's copy of the theme, which may throw as a private window's does
function stubCopy(throws = false) {
  const copy = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => {
      if (throws) throw new Error("blocked");
      return copy.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (throws) throw new Error("blocked");
      copy.set(key, value);
    },
  });
  return copy;
}

afterEach(() => vi.unstubAllGlobals());

describe("the light and the dark theme", () => {
  test("are the defaults, with the theme in use on the side of its kind", () => {
    expect(pairOf(undefined, "midnight")).toEqual(DEFAULT_PAIR);
    expect(pairOf(undefined, "slate")).toEqual({ light: "daylight", dark: "slate" });
    expect(pairOf(null, "sora")).toEqual({ light: "sora", dark: "midnight" });
  });

  test("are as kept, any theme on either side, a bad one as with none", () => {
    expect(pairOf({ light: "mono", dark: "deep" }, "sora")).toEqual({ light: "mono", dark: "deep" });
    expect(pairOf({ light: "x", dark: "deep" }, "pastel")).toEqual({ light: "pastel", dark: "deep" });
  });

  test("put the theme in use on the pair's side, else on the side of its kind", () => {
    const pair = { light: "mono", dark: "daylight" } as const;
    expect(sideOf("mono", pair)).toBe("light");
    expect(sideOf("daylight", pair)).toBe("dark");
    expect(sideOf("sora", pair)).toBe("light");
    expect(sideOf("deep", pair)).toBe("dark");
    expect(THEMES.filter((theme) => theme.light).map((theme) => theme.id)).toEqual(["daylight", "sora", "pastel"]);
  });
});

describe("themeOf", () => {
  test("a valid id is that theme", () => {
    expect(themeOf("midnight").id).toBe("midnight");
  });

  test("anything else is Midnight", () => {
    for (const value of ["gone", null, undefined, 3, {}])
      expect(themeOf(value).id).toBe("midnight");
    expect(DEFAULT_THEME).toBe("midnight");
  });
});

describe("loadTheme / saveTheme", () => {
  test("what is saved is read, and copied for the page start", () => {
    const copy = stubCopy();
    const kept: Record<string, string> = {};
    stubStorage(kept);
    saveTheme("midnight");
    expect(kept["trade-gamma.theme"]).toBe("midnight");
    expect(copy.get("trade-gamma.theme")).toBe("midnight");
    expect(loadTheme()).toBe("midnight");
    saveTheme("slate");
    expect(kept["trade-gamma.theme"]).toBe("slate");
    expect(copy.get("trade-gamma.theme")).toBe("slate");
    expect(loadTheme()).toBe("slate");
  });

  test("nothing kept, or a value that is no theme, is Midnight", () => {
    stubStorage({});
    expect(loadTheme()).toBe("midnight");
    stubStorage({ "trade-gamma.theme": "gone" });
    expect(loadTheme()).toBe("midnight");
  });

  test("a copy that cannot be written breaks nothing: the theme is still kept", () => {
    stubCopy(true);
    const kept: Record<string, string> = {};
    stubStorage(kept);
    expect(() => saveTheme("slate")).not.toThrow();
    expect(loadTheme()).toBe("slate");
  });

  test("a page that keeps nothing gives Midnight", () => {
    stubStorage("throws");
    expect(loadTheme()).toBe("midnight");
  });
});

describe("THEMES", () => {
  test("the ids index.html knows are the ones here", () => {
    const list = /var themes = \[([^\]]*)\]/.exec(html)![1];
    const ids = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    expect(ids).toEqual(THEMES.map(({ id }) => id));
  });

  test("Midnight is first, Slate follows", () => {
    expect(THEMES.slice(0, 2).map(({ id, name }) => [id, name])).toEqual([
      ["midnight", "Midnight"],
      ["slate", "Slate"],
    ]);
    expect(themeOf("slate").id).toBe("slate");
  });

  test("Mono follows Slate, with white up candles and slate-blue down ones in index.css", () => {
    expect(THEMES.map(({ id }) => id).slice(0, 3)).toEqual([
      "midnight",
      "slate",
      "mono",
    ]);
    expect(themeOf("mono").name).toBe("Mono");
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    const block = /\[data-theme='mono'\] \{([^}]*)\}/.exec(css)![1];
    expect(block).toMatch(/--candle-up-body:\s*#ffffff;/);
    expect(block).toMatch(/--candle-up-border:\s*#ffffff;/);
    expect(block).toMatch(/--candle-down-body:\s*#6e7fa0;/);
  });

  test("the pre-market band's color is a token of the base theme and of each light one (Slate and Mono inherit Midnight's)", () => {
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    for (const selector of [":root,\n[data-theme='midnight']", "[data-theme='daylight']", "[data-theme='sora']", "[data-theme='pastel']"]) {
      const start = css.indexOf(selector);
      expect(start, selector).toBeGreaterThanOrEqual(0);
      const block = css.slice(start, css.indexOf("}", start));
      expect(block, selector).toMatch(/--premarket-bg:\s*rgba\(/);
    }
  });

  test("the MIS's colors are its own in the base theme and in each light one (the other dark ones inherit Midnight's)", () => {
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    for (const selector of [":root,\n[data-theme='midnight']", "[data-theme='daylight']", "[data-theme='sora']", "[data-theme='pastel']"]) {
      const start = css.indexOf(selector);
      const block = css.slice(start, css.indexOf("}", start));
      const tokens = [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6}|rgba?\([^)]*\));/g)];
      const mis = tokens.filter(([, name]) => name.startsWith("--mis-"));
      expect(mis.map(([, name]) => name), selector).toEqual([
        "--mis-up",
        "--mis-fading-up",
        "--mis-down",
        "--mis-fading-down",
        "--mis-warm",
        "--mis-signal",
        "--mis-tick",
        "--mis-add",
        "--mis-vold",
      ]);
      // No other token of the theme has any of them
      for (const [, name, color] of mis)
        expect(tokens.filter((other) => other[2] === color).map((other) => other[1]), selector).toEqual([name]);
    }
  });

  test("each has a block of tokens in index.css", () => {
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    for (const { id } of THEMES) expect(css).toContain(`[data-theme='${id}']`);
  });

  test("Midnight and each light theme set the ATR levels' color, the dark ones that follow Midnight inheriting it", () => {
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    for (const id of ["midnight", "daylight", "sora", "pastel"]) {
      const block = new RegExp(`\\[data-theme='${id}'\\] \\{([^}]*)\\}`).exec(css)![1];
      expect(block, id).toContain("--indicator-atr:");
    }
  });

  test("each block sets every token a swatch reads, so none is inherited from the page theme", () => {
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    const swatch = [
      "--bg",
      "--border",
      "--grid",
      "--volume-positive",
      "--volume-negative",
      "--candle-up-body",
      "--candle-up-border",
      "--candle-up-wick",
      "--candle-down-body",
      "--candle-down-border",
      "--candle-down-wick",
    ];
    for (const { id } of THEMES) {
      const block = new RegExp(`\\[data-theme='${id}'\\] \\{([^}]*)\\}`).exec(
        css,
      )![1];
      for (const token of swatch)
        expect(block, `${id} ${token}`).toContain(`${token}:`);
    }
  });

  test("each has a name and a ramp of four stops, the last opaque", () => {
    for (const theme of THEMES) {
      expect(theme.name).not.toBe("");
      expect(theme.ramp).toHaveLength(4);
      expect(theme.ramp[3][3]).toBe(1);
    }
  });

  test("Daylight is a light theme whose ramp darkens as the intensity grows", () => {
    const daylight = themeOf("daylight");
    expect(daylight.name).toBe("Daylight");
    const [faint, , , strongest] = daylight.ramp;
    expect(faint[3]).toBe(0);
    // The strongest stop is darker than the faintest one, which a dark ramp's isn't
    const light = ([r, g, b]: readonly number[]) => r + g + b;
    expect(light(strongest)).toBeLessThan(light(faint));
  });

  test("Sora follows Daylight, light with Daylight's ramp, translucent candles and black wicks", () => {
    expect(THEMES.map(({ id }) => id).slice(3, 5)).toEqual([
      "daylight",
      "sora",
    ]);
    const sora = themeOf("sora");
    expect(sora.name).toBe("Sora");
    expect(sora.ramp).toEqual(themeOf("daylight").ramp);
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    const block = /\[data-theme='sora'\] \{([^}]*)\}/.exec(css)![1];
    expect(block).toMatch(/--bg:\s*#f1f1f1;/);
    expect(block).toMatch(/--candle-up-body:\s*rgba\(208, 212, 222, 0\.71\);/);
    expect(block).toMatch(/--candle-down-body:\s*rgba\(72, 83, 109, 0\.71\);/);
    for (const token of ["up-border", "up-wick", "down-border", "down-wick"])
      expect(block).toMatch(new RegExp(`--candle-${token}:\\s*#000000;`));
    expect(block).toMatch(/color-scheme:\s*light;/);
  });

  test("Pastel follows Sora, light with Daylight's ramp, solid blue and pink candles and dark gray wicks", () => {
    expect(THEMES.map(({ id }) => id).slice(3)).toEqual([
      "daylight",
      "sora",
      "pastel",
      "deep",
    ]);
    const pastel = themeOf("pastel");
    expect(pastel.name).toBe("Pastel");
    expect(pastel.ramp).toEqual(themeOf("daylight").ramp);
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    const block = /\[data-theme='pastel'\] \{([^}]*)\}/.exec(css)![1];
    expect(block).toMatch(/--bg:\s*#ffffff;/);
    expect(block).toMatch(/--candle-up-body:\s*#89b8f5;/);
    expect(block).toMatch(/--candle-down-body:\s*#ec87a8;/);
    for (const token of ["up-border", "up-wick", "down-border", "down-wick"])
      expect(block).toMatch(new RegExp(`--candle-${token}:\\s*#414141;`));
    expect(block).toMatch(/color-scheme:\s*light;/);
  });

  test("Deep follows Pastel, dark with Midnight's ramp, neon green and purple candles and gray wicks", () => {
    const deep = themeOf("deep");
    expect(deep.name).toBe("Deep");
    expect(deep.ramp).toEqual(themeOf("midnight").ramp);
    const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
    const block = /\[data-theme='deep'\] \{([^}]*)\}/.exec(css)![1];
    expect(block).toMatch(/--bg:\s*#0d0d0d;/);
    expect(block).toMatch(/--candle-up-body:\s*#03d600;/);
    expect(block).toMatch(/--candle-down-body:\s*#5c2698;/);
    for (const token of ["up-border", "up-wick", "down-border", "down-wick"])
      expect(block).toMatch(new RegExp(`--candle-${token}:\\s*#808080;`));
  });
});
