// Ambient module shim for react-apexcharts (no bundled .d.ts in v2)
// Must use no top-level imports — this is an ambient declaration file.

declare module "react-apexcharts" {
  import React = require("react");

  export interface ApexChartProps {
    type:
      | "line"
      | "area"
      | "bar"
      | "pie"
      | "donut"
      | "scatter"
      | "bubble"
      | "heatmap"
      | "candlestick"
      | "boxPlot"
      | "radar"
      | "polarArea"
      | "rangeBar"
      | "rangeArea"
      | "treemap";
    series: ApexAxisChartSeries | ApexNonAxisChartSeries;
    options?: ApexCharts.ApexOptions;
    width?: string | number;
    height?: string | number;
  }

  class ReactApexChart extends React.Component<ApexChartProps> {}
  export default ReactApexChart;
}
