const MiniMusicLoops = (() => {
  // Short original loops. Pitches are MIDI notes, and zero denotes a rest.
  const tracks=[
    {id:'retro',icon:'▷',name:'레트로 도트 01',style:'레트로',beat:.29,notes:[60,67,72,0,67,64,62,67,60,64,69,72,67,64,62,0]},
    {id:'cafe',icon:'☕',name:'도트 카페',style:'잔잔한',beat:.46,notes:[62,65,69,72,0,69,67,65,60,64,67,71,0,67,64,60]},
    {id:'rain',icon:'🌧',name:'비 오는 방',style:'로파이',beat:.52,notes:[69,0,67,64,62,0,65,62,67,64,60,0,62,65,64,0]},
    {id:'walk',icon:'🕹',name:'8bit 산책',style:'경쾌한',beat:.22,notes:[60,64,67,72,74,72,67,0,65,69,72,77,76,72,67,0]}
  ];
  const rate=22050;
  function renderSamples(track){
    const step=Math.round(rate*track.beat);
    const samples=new Float32Array(step*track.notes.length);
    track.notes.forEach((note,index)=>{
      if(!note)return;
      const freq=440*2**((note-69)/12);
      for(let i=0;i<step;i++){
        const time=i/rate,phase=2*Math.PI*freq*time;
        const env=Math.min(1,time/.012)*Math.exp(-4*i/step)*Math.min(1,(step-i)/150);
        samples[index*step+i]=env*(.13*Math.sin(phase)+.035*Math.sin(phase*3));
      }
    });
    return samples;
  }
  return {tracks,rate,renderSamples};
})();
if(typeof module !== 'undefined')module.exports=MiniMusicLoops;
