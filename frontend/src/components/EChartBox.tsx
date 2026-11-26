import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DataZoomSliderComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers'
import { useEffect, useRef } from 'react'

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, DataZoomSliderComponent, CanvasRenderer, SVGRenderer])

/** 原生 ECharts 挂载，避免 react-echarts-for-react 在 React 19 下 insertBefore 崩溃 */
export function EChartBox({ option, height = 360, printable, onPrintReady, onChartReady }: { option: echarts.EChartsCoreOption; height?: number; printable?: boolean; onPrintReady?: (ready: boolean) => void; onChartReady?: (chart: echarts.ECharts | null) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    const node = el.current
    if (!node) return
    const chart = echarts.init(node)
    chartRef.current = chart
    const ro = new ResizeObserver(() => chart.resize())
    ro.observe(node)
    return () => {
      ro.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: !onChartReady, lazyUpdate: true })
    chartRef.current?.resize()
  }, [option, onChartReady])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart || !onChartReady) return
    onChartReady(chart)
    return () => onChartReady(null)
  }, [onChartReady])

  const paper = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!printable || !paper.current) return
    const target = paper.current
    const vector = echarts.init(null, undefined, { renderer: 'svg', ssr: true, width: 680, height: 270 })
    try {
      vector.setOption({ ...option, animation: false })
      target.innerHTML = vector.renderToSVGString()
    } finally {
      vector.dispose()
    }
    onPrintReady?.(true)
    return () => { target.replaceChildren(); onPrintReady?.(false) }
  }, [option, printable, onPrintReady])

  return <>
    <div ref={el} style={{ height, width: '100%' }} className={printable ? 'min-w-0 no-print' : 'min-w-0'} />
    {printable && <div ref={paper} className="paper-chart" />}
  </>
}
