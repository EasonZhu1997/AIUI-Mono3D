import { Headset } from '../../lib/orientation.js'

const trackingText={
  zh:['保持正视','3DoF','跟踪中断','固定视角'],
  fr:['Regardez devant','3DoF','Suivi perdu','Vue fixe'],
  en:['Look ahead','3DoF','Tracking lost','Fixed view'],
  ja:['正面を向く','3DoF','追跡中断','固定視点']
}
export function tracking(locale,notify){
  const head=new Headset({responsive:true})
  let state=-1,started
  function label(next){
    if(next===state)return
    state=next
    notify(trackingText[locale][next])
  }
  return {
    start(){started=Date.now();head.start();label(0)},
    stop(){head.stop()},
    view(){
      const now=Date.now()
      // Do not anchor to the first settling samples from the RG sensor.
      // Once locked the reference stays fixed for this page session.
      if(!head.origin){
        if(now-started<1600)head.recenter()
        else if(now-head.stableFrom>=450)head.lock(now)
      }
      const view=head.view(now)
      label(view?1:head.origin?2:!head.sensor||(!head.seq&&now-started>1500)?3:0)
      return view
    }
  }
}
