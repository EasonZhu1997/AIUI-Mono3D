// Ink imports Wasm as binary assets. Pad the section length to three
// LEB bytes, or use an empty name section for the four-byte variant.
export function wrapSequence(clip){
  return wrapAsset(clip,'M3S');
}

export function wrapAsset(clip,tag){
  if(!/^[A-Z0-9]{3}$/.test(tag))throw Error('expected three ASCII tag bytes');
  const n=clip.length+4;
  if(n>=2**28)throw new RangeError('Ink asset too large');
  const extra=n>=2**21;
  const header=Buffer.from([0,97,115,109,1,0,0,0,...(extra?[0,1,0]:[]),
    0,128|(n&127),128|((n>>>7)&127),
    ...(extra?[128|((n>>>14)&127),n>>>21]:[n>>>14]),3,...Buffer.from(tag)]);
  return {data:Buffer.concat([header,clip]),offset:header.length};
}
