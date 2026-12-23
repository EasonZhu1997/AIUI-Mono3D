// Format one completed lab round for the copy button. Units stay explicit and the source is marked as browser drawing data.
export function formatRoundText(round){
  return `浏览器绘制 · ${round.mode} ${round.count} · ${round.limit}\n`
    + `绘制 ${round.fps} 帧/秒 · 耗时 P95 ${round.cost} ms · 间隔 P95 ${round.gap} ms`;
}
