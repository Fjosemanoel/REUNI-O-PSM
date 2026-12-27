(function(global){
  'use strict';
  const maxEntries=30;
  const maxBytes=32*1024*1024;
  let baseline=null, restoring=false, bytes=0;
  const history=[];
  function snapshot(sections){
    return Object.fromEntries(Object.entries(sections).map(([key,value])=>[key,JSON.stringify(value??null)]));
  }
  function reset(sections){
    baseline=snapshot(sections);history.length=0;bytes=0;
  }
  function capture(sections){
    if(restoring)return;
    const next=snapshot(sections);
    if(!baseline){baseline=next;return;}
    const before={};
    let size=0;
    for(const [key,value] of Object.entries(next)){
      if(value===baseline[key])continue;
      before[key]=baseline[key]??'null';
      size+=before[key].length*2;
    }
    baseline=next;
    if(!Object.keys(before).length)return;
    if(size>maxBytes){history.length=0;bytes=0;return;}
    history.push({before,size});bytes+=size;
    while(history.length>maxEntries||bytes>maxBytes)bytes-=history.shift().size;
  }
  async function undo(restore,readSections){
    if(restoring||!history.length)return false;
    const entry=history.pop();bytes-=entry.size;
    restoring=true;
    try{
      await restore(Object.fromEntries(Object.entries(entry.before).map(([key,value])=>[key,JSON.parse(value)])));
      return true;
    }catch(error){
      history.push(entry);bytes+=entry.size;
      throw error;
    }finally{
      baseline=snapshot(readSections());restoring=false;
    }
  }
  global.PSMUndo=Object.freeze({reset,capture,undo,available:()=>history.length>0});
})(window);
