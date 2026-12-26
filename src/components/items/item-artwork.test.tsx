// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ItemArtwork } from "./item-artwork";

describe("ItemArtwork", () => {
  it("falls back to the existing placeholder when configured artwork is missing", () => {
    render(<ItemArtwork src="/assets/enemies/missing.png" alt="Missing enemy art" />);
    const image = screen.getByRole("img", { name: "Missing enemy art" });

    fireEvent.error(image);

    expect(screen.getByRole("img", { name: "Missing enemy art" }).getAttribute("src"))
      .toContain("placeholder.png");
  });
});
