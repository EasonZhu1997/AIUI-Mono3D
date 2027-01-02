// Format one completed lab round for the copy button. Units stay explicit and the source is marked as browser drawing data.
export function formatRoundText(round){
  return `浏览器绘制 · ${round.mode} ${round.count} · ${round.limit}\n`
    + `绘制 ${round.fps} 帧/秒 · 耗时 P95 ${round.cost} ms · 间隔 P95 ${round.gap} ms`;
}

// A permission prompt can outlive a reset or a newer click. Only the
// latest request may update the status or select the manual copy field.
export function bindRoundCopy(button,status,box,writeText=text=>navigator.clipboard.writeText(text)){
  let report=null,request=0;
  function clear(){
    status.textContent='';box.hidden=true;box.value='';
  }
  button.onclick=async()=>{
    if(!report)return;
    const id=++request,text=formatRoundText(report);
    clear();
    try{
      await writeText(text);
      if(id===request)status.textContent='已复制本轮数据';
    }catch{
      if(id!==request)return;
      box.value=text;box.hidden=false;box.focus();box.select();
      status.textContent='无法写入剪贴板，已选中文本，请手动复制';
    }
  };
  return function setReport(round){
    report=round;
    button.disabled=!round;
    if(!round){request++;clear()}
  };
}
