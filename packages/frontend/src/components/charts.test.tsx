import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AllocationChart } from "./charts";
import type { TokenPnlRow } from "@/lib/types";

function makeRow(overrides: Partial<TokenPnlRow>): TokenPnlRow {
  return {
    wallet_address: "0xwallet",
    token_address: "0xtoken",
    token_symbol: "weth",
    token_name: null,
    canonical_symbol: "eth",
    logo_url: null,
    quantity: 1,
    average_cost_basis_usd: 1000,
    cost_basis_total_usd: 1000,
    realized_pnl_usd: 0,
    unrealized_pnl_usd: 250,
    last_price_usd: 1250,
    market_value_usd: 1250,
    updated_at: 0,
    ...overrides,
  };
}

describe("AllocationChart", () => {
  it("renders a visible donut when exactly one token has positive value", () => {
    render(
      <AllocationChart
        rows={[
          makeRow({ token_symbol: "weth", market_value_usd: 27.1, last_price_usd: 1734.83, quantity: 0.0156 }),
          makeRow({ token_address: "0xzero1", token_symbol: "usdc", market_value_usd: 0, last_price_usd: 1, quantity: 0 }),
          makeRow({ token_address: "0xzero2", token_symbol: "degen", market_value_usd: 0, last_price_usd: 0.01, quantity: 0 }),
        ]}
      />,
    );

    expect(screen.getByLabelText("WETH allocation donut")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.getByText("$27.10")).toBeInTheDocument();
  });

  it("returns nothing when every token has zero market value", () => {
    const { container } = render(
      <AllocationChart
        rows={[
          makeRow({ token_symbol: "usdc", market_value_usd: 0, quantity: 0, last_price_usd: 1 }),
          makeRow({ token_address: "0xzero2", token_symbol: "degen", market_value_usd: 0, quantity: 0, last_price_usd: 0.01 }),
        ]}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});