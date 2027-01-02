export const palette=[
  ['28566e','edf5f9','d3e7f1'],['446246','f1f6ee','dfead8'],
  ['705727','faf6ec','f0e5cb'],['605076','f5f0f9','e7dcf0']
];

// Load only when exporting. The crest is the same PNG used by the Central.
// Decoding the same-origin image does not require new network permissions.
async function crestPng(){
  const image=new Image();
  image.src=new URL('./icons/bravonexo-192-v1.png',import.meta.url).href;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=192;
  canvas.getContext('2d').drawImage(image,0,0,192,192);
  return canvas.toDataURL('image/png');
}

export async function makeBrandedPdf(renderPdf,report,paper){
  const [,crest]=await Promise.all([import('./vendor/pdf-lib-1.17.1.min.js'),crestPng()]);
  return renderPdf(report,paper,globalThis.PDFLib,crest);
}

export function downloadPdf(bytes,filename){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);
  try{link.click();}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
}
