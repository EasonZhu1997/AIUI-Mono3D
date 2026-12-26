// Use this data either in Stage or with an existing player's camera.
// The application draws its own labels over the fixed reference regions.
export const trainingMenu={
  camera:{mode:'simulate'},layers:[{id:'coach',asset:'original',clip:'jog'}],
  hotspots:[
    {id:'run',x:140,y:150,width:90,height:52,dwellMs:450},
    {id:'box',x:250,y:150,width:90,height:52,dwellMs:450}
  ],
  triggers:[
    {hotspot:'run',layer:'coach',clip:'jog'},
    {hotspot:'box',layer:'coach',clip:'boxing'},
    {key:'ArrowDown',layer:'coach',clip:'boxing'},
    {axis:'yaw',degrees:8,dwellMs:300,layer:'coach',clip:'jog'}
  ]
}
