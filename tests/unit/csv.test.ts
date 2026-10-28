import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, toCsv } from "@/lib/csv";

describe("csv", () => {
  it("parses quoted fields, escaped quotes, CRLF and a BOM", () => {
    const text = '﻿name,address,cod\r\n"Haddad, Rana","Bldg ""12""\nHamra",45\r\nAli,Main St,10\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ["name", "address", "cod"],
      ["Haddad, Rana", 'Bldg "12"\nHamra', "45"],
      ["Ali", "Main St", "10"],
    ]);
  });

  it("detects semicolon and tab delimiters", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("writes CSV that round-trips and neutralises formulas", () => {
    const out = toCsv([["x", "y"], ["=cmd()", 'a,"b"']]);
    expect(out.startsWith("﻿")).toBe(true);
    expect(parseCsv(out)).toEqual([["x", "y"], ["'=cmd()", 'a,"b"']]);
  });
});
