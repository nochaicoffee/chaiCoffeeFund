import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { PickChips, Picked } from "./InPageFilter";
import { NO_PICK } from "./noPick";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));

const views = { [NO_PICK]: "every loan", a: "only a" };
const picks = [
  { id: NO_PICK, name: "All loans", href: "/p" },
  { id: "a", name: "A", href: "/p?loan=a" },
];
const shown = () => renderToStaticMarkup(<Picked param="loan" views={views} />);
const current = () => /<a href="([^"]+)" aria-current="page"/.exec(renderToStaticMarkup(<PickChips label="Loans" param="loan" picks={picks} />))?.[1];

describe("InPageFilter", () => {
  beforeEach(() => {
    search = "";
  });

  it("keeps the key the server pages use out of a browser-only file, which would hand the server a reference instead of the string", () => {
    expect(readFileSync(new URL("./noPick.ts", import.meta.url), "utf8")).not.toMatch(/^["']use client["']/m);
  });

  it("shows everything, and marks All, when the address picks nothing", () => {
    expect(shown()).toBe("every loan");
    expect(current()).toBe("/p");
  });

  it("shows the choice the address names", () => {
    search = "loan=a";
    expect(shown()).toBe("only a");
    expect(current()).toBe("/p?loan=a");
  });

  it("shows everything for a choice that isn't there", () => {
    for (const value of ["loan=gone", "loan=", "loan=toString"]) {
      search = value;
      expect(shown()).toBe("every loan");
      expect(current()).toBe("/p");
    }
  });
});
