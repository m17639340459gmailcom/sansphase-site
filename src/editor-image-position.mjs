// File selection and editor.focus() used to scroll two different containers.
// Capture the caret before the native picker opens; restore focus without scrolling.
export function captureImagePosition(editor,panel,win=window){
 return {editor,doc:editor.state.doc,from:editor.state.selection.from,to:editor.state.selection.to,top:panel.scrollTop,left:panel.scrollLeft,windowX:win.scrollX,windowY:win.scrollY};
}
export function insertImageAtPosition(editor,panel,image,saved,win=window){
 if(!editor||editor.isDestroyed||saved?.editor!==editor)return false;
 const top=saved.top,left=saved.left,x=saved.windowX,y=saved.windowY;
 if(image.bookRole==='scan'){
  const resolved=saved.doc.resolve(saved.from);
  const paragraph=resolved.parent;
  if(resolved.depth!==1||paragraph.type.name!=='paragraph')return false;
  const blockId=paragraph.attrs.bookBlock;
  let position;
  editor.state.doc.forEach((node,offset)=>{
   if(node===paragraph||(blockId&&node.type.name==='paragraph'&&node.attrs.bookBlock===blockId))position=offset;
  });
  if(position===undefined||!editor.commands.insertContentAt(position,{type:'image',attrs:image},{updateSelection:false}))return false;
 }else{
  const end=editor.state.doc.content.size;
  editor.chain().setTextSelection({from:Math.min(saved.from,end),to:Math.min(saved.to,end)}).setImage(image).run();
 }
 const restore=()=>{if(!editor.isDestroyed){editor.view.dom.focus({preventScroll:true});panel.scrollTop=top;panel.scrollLeft=left;win.scrollTo(x,y);}};
 restore();win.requestAnimationFrame(restore);return true;
}
